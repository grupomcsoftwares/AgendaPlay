import { Router, type IRouter } from "express";
import { eq, and, desc, inArray, isNull, or, sql } from "drizzle-orm";
import {
  db,
  clientsTable,
  appointmentsTable,
  queueTable,
  loyaltyPointsTable,
  clientSubscriptionsTable,
  subscriptionPlansTable,
} from "@workspace/db";
import {
  ListClientsQueryParams,
  CreateClientBody,
  GetClientParams,
  UpdateClientParams,
  UpdateClientBody,
  DeleteClientParams,
  DeleteClientBody,
  FindClientsByPhoneQueryParams,
  FindClientsByPhoneResponse,
  GetClientProfileResponse,
  GetClientDeleteImpactParams,
  GetClientDeleteImpactResponse,
} from "@workspace/api-zod";
import { broadcastQueueUpdate } from "./queue.js";
import { requireActiveAuth } from "../middleware/accountActive.js";
import { backfillFamilyBookingClients } from "../lib/familyClientBackfill.js";
import { duplicatePhoneConfirmationMatches } from "../lib/clientPhoneDuplicates.js";
import { buildClientDeletionImpact } from "../lib/clientDeletionImpact.js";

const router: IRouter = Router();
type ClientDeletionSelectExecutor = Pick<typeof db, "select">;

async function loadClientDeletionImpact(
  executor: ClientDeletionSelectExecutor,
  userId: string,
  client: typeof clientsTable.$inferSelect,
) {
  const normalizedPhone = client.phone.replace(/\D/g, "");
  const appointmentMatches = [eq(appointmentsTable.clientId, client.id)];
  if (client.registrationSource !== "family_booking" && normalizedPhone.length >= 10) {
    appointmentMatches.push(
      and(
        isNull(appointmentsTable.clientId),
        eq(appointmentsTable.bookedForAnotherPerson, false),
        or(
          sql`regexp_replace(COALESCE(${appointmentsTable.subscriberPhone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
          sql`regexp_replace(COALESCE(substring(${appointmentsTable.notes} from 'Tel:[[:space:]]*([^.]+)'), ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
        ),
      )!,
    );
  }

  const appointments = await executor.select({
    id: appointmentsTable.id,
    scheduledAt: appointmentsTable.scheduledAt,
    status: appointmentsTable.status,
  }).from(appointmentsTable)
    .where(and(eq(appointmentsTable.userId, userId), or(...appointmentMatches)));

  const otherProfiles = normalizedPhone
    ? await executor.select({ id: clientsTable.id }).from(clientsTable)
        .where(and(
          eq(clientsTable.userId, userId),
          sql`${clientsTable.id} <> ${client.id}`,
          sql`regexp_replace(COALESCE(${clientsTable.phone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
        ))
    : [];

  const loyaltyPhoneMatch = normalizedPhone
    ? sql`regexp_replace(COALESCE(${loyaltyPointsTable.clientPhone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`
    : eq(loyaltyPointsTable.clientPhone, client.phone);
  const loyaltyBalances = await executor.select({
    clientPhone: loyaltyPointsTable.clientPhone,
    points: loyaltyPointsTable.points,
    updatedAt: loyaltyPointsTable.updatedAt,
  }).from(loyaltyPointsTable)
    .where(and(
      eq(loyaltyPointsTable.userId, userId),
      loyaltyPhoneMatch,
    ));

  const activeSubscriptions = normalizedPhone
    ? await executor.select({
        id: clientSubscriptionsTable.id,
        planName: subscriptionPlansTable.name,
        expiresAt: clientSubscriptionsTable.expiresAt,
        creditsRemaining: clientSubscriptionsTable.creditsRemaining,
      }).from(clientSubscriptionsTable)
        .leftJoin(
          subscriptionPlansTable,
          and(
            eq(subscriptionPlansTable.id, clientSubscriptionsTable.planId),
            eq(subscriptionPlansTable.userId, userId),
          ),
        )
        .where(and(
          eq(clientSubscriptionsTable.userId, userId),
          eq(clientSubscriptionsTable.status, "active"),
          sql`regexp_replace(COALESCE(${clientSubscriptionsTable.clientPhone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
          sql`(${clientSubscriptionsTable.expiresAt} IS NULL OR ${clientSubscriptionsTable.expiresAt} > NOW())`,
        ))
        .orderBy(desc(clientSubscriptionsTable.createdAt))
    : [];

  return buildClientDeletionImpact({
    client,
    appointments,
    loyaltyBalances,
    otherProfilesWithPhone: otherProfiles.length,
    activeSubscriptions,
  });
}

router.get("/clients", requireActiveAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId!;
  const query = ListClientsQueryParams.safeParse(req.query);
  await backfillFamilyBookingClients(userId);
  const allClients = await db.select().from(clientsTable)
    .where(eq(clientsTable.userId, userId))
    .orderBy(clientsTable.name);
  const search = query.success ? query.data.search?.trim().toLocaleLowerCase("pt-BR") : undefined;
  const visibleClients = search
    ? allClients.filter((client) =>
        client.name.toLocaleLowerCase("pt-BR").includes(search) ||
        client.phone.toLocaleLowerCase("pt-BR").includes(search)
      )
    : allClients;
  const responsibleByPhone = new Map<string, string>();
  for (const client of [...allClients].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    if (client.registrationSource === "family_booking") continue;
    const phone = client.phone.replace(/\D/g, "");
    if (phone && !responsibleByPhone.has(phone)) responsibleByPhone.set(phone, client.name);
  }
  res.json(visibleClients.map((client) => ({
    ...client,
    registeredByName: client.registrationSource === "family_booking"
      ? responsibleByPhone.get(client.phone.replace(/\D/g, "")) ?? null
      : null,
    createdAt: client.createdAt.toISOString(),
  })));
});

router.get("/clients/phone-candidates", requireActiveAuth, async (req, res): Promise<void> => {
  const parsed = FindClientsByPhoneQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const userId = req.session.userId!;
  const normalizedPhone = parsed.data.phone.replace(/\D/g, "");
  if (!normalizedPhone) {
    res.status(400).json({ error: "Informe um telefone válido." });
    return;
  }

  const candidates = await db.select().from(clientsTable)
    .where(and(
      eq(clientsTable.userId, userId),
      sql`regexp_replace(COALESCE(${clientsTable.phone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
    ))
    .orderBy(clientsTable.name);

  res.json(FindClientsByPhoneResponse.parse(candidates.map((client) => ({
    ...client,
    createdAt: client.createdAt.toISOString(),
  }))));
});

router.get("/clients/:id/profile", requireActiveAuth, async (req, res): Promise<void> => {
  const params = GetClientParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const userId = req.session.userId!;
  await backfillFamilyBookingClients(userId);

  const [client] = await db.select().from(clientsTable)
    .where(and(eq(clientsTable.id, params.data.id), eq(clientsTable.userId, userId)));
  if (!client) {
    res.status(404).json({ error: "Client not found" });
    return;
  }

  const normalizedPhone = client.phone.replace(/\D/g, "");
  const appointmentMatches = [
    eq(appointmentsTable.clientId, client.id),
    ...(client.registrationSource === "family_booking" || normalizedPhone.length < 10
      ? []
      : [
          and(
            isNull(appointmentsTable.clientId),
            eq(appointmentsTable.bookedForAnotherPerson, false),
            or(
              sql`regexp_replace(COALESCE(${appointmentsTable.subscriberPhone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
              sql`regexp_replace(COALESCE(substring(${appointmentsTable.notes} from 'Tel:[[:space:]]*([^.]+)'), ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
            ),
          ),
        ]),
  ];

  const appointments = await db.select({
    id: appointmentsTable.id,
    clientName: appointmentsTable.clientName,
    serviceName: appointmentsTable.serviceName,
    servicePrice: appointmentsTable.servicePrice,
    scheduledAt: appointmentsTable.scheduledAt,
    status: appointmentsTable.status,
    barberName: appointmentsTable.barberName,
    bookedForAnotherPerson: appointmentsTable.bookedForAnotherPerson,
  }).from(appointmentsTable)
    .where(and(eq(appointmentsTable.userId, userId), or(...appointmentMatches)))
    .orderBy(desc(appointmentsTable.scheduledAt));

  let familyMembers: typeof client[] = [];
  if (normalizedPhone.length >= 10) {
    const familyProfiles = await db.select().from(clientsTable)
      .where(and(
        eq(clientsTable.userId, userId),
        eq(clientsTable.registrationSource, "family_booking"),
        sql`regexp_replace(COALESCE(${clientsTable.phone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
        sql`${clientsTable.id} <> ${client.id}`,
      ))
      .orderBy(clientsTable.name);

    if (client.registrationSource === "family_booking") {
      const [responsibleClient] = await db.select().from(clientsTable)
        .where(and(
          eq(clientsTable.userId, userId),
          sql`${clientsTable.registrationSource} <> 'family_booking'`,
          sql`regexp_replace(COALESCE(${clientsTable.phone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
        ))
        .orderBy(desc(clientsTable.createdAt), desc(clientsTable.id))
        .limit(1);
      familyMembers = [
        ...(responsibleClient ? [responsibleClient] : []),
        ...familyProfiles,
      ];
    } else {
      familyMembers = familyProfiles;
    }
  }

  res.json(GetClientProfileResponse.parse({
    client: { ...client, createdAt: client.createdAt.toISOString() },
    appointments: appointments.map((appointment) => ({
      ...appointment,
      servicePrice: Number(appointment.servicePrice),
      scheduledAt: appointment.scheduledAt.toISOString(),
    })),
    familyMembers: familyMembers.map((familyMember) => ({
      ...familyMember,
      registeredByName: null,
      createdAt: familyMember.createdAt.toISOString(),
    })),
  }));
});

router.get("/clients/:id/delete-impact", requireActiveAuth, async (req, res): Promise<void> => {
  const params = GetClientDeleteImpactParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const userId = req.session.userId!;
  const [client] = await db.select().from(clientsTable)
    .where(and(eq(clientsTable.id, params.data.id), eq(clientsTable.userId, userId)));
  if (!client) {
    res.status(404).json({ error: "Client not found" });
    return;
  }

  const impact = await loadClientDeletionImpact(db, userId, client);
  res.json(GetClientDeleteImpactResponse.parse(impact));
});

router.post("/clients", requireActiveAuth, async (req, res): Promise<void> => {
  const parsed = CreateClientBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const userId = req.session.userId!;
  const { confirmedDuplicateClientIds = [], ...clientData } = parsed.data;
  const normalizedPhone = clientData.phone.replace(/\D/g, "");
  if (!normalizedPhone) {
    res.status(400).json({ error: "Informe um telefone válido." });
    return;
  }

  const creation = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${normalizedPhone}))`);
    const existingClients = await tx.select({ id: clientsTable.id }).from(clientsTable)
      .where(and(
        eq(clientsTable.userId, userId),
        sql`regexp_replace(COALESCE(${clientsTable.phone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
      ));
    if (!duplicatePhoneConfirmationMatches(
      existingClients.map((client) => client.id),
      confirmedDuplicateClientIds,
    )) {
      return { kind: "duplicate" as const };
    }

    const [client] = await tx.insert(clientsTable).values({
      ...clientData,
      userId,
      registrationSource: "barber_panel",
    }).returning();
    return { kind: "created" as const, client };
  });

  if (creation.kind === "duplicate") {
    res.status(409).json({
      error: "O telefone já está associado a outro cadastro. Confira os resultados e confirme novamente.",
    });
    return;
  }

  const { client } = creation;
  res.status(201).json({ ...client, createdAt: client.createdAt.toISOString() });
});

router.get("/clients/:id", requireActiveAuth, async (req, res): Promise<void> => {
  const params = GetClientParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const userId = req.session.userId!;
  const [client] = await db.select().from(clientsTable)
    .where(and(eq(clientsTable.id, params.data.id), eq(clientsTable.userId, userId)));
  if (!client) {
    res.status(404).json({ error: "Client not found" });
    return;
  }
  res.json({ ...client, createdAt: client.createdAt.toISOString() });
});

router.patch("/clients/:id", requireActiveAuth, async (req, res): Promise<void> => {
  const params = UpdateClientParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateClientBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const userId = req.session.userId!;

  const client = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(clientsTable)
      .where(and(eq(clientsTable.id, params.data.id), eq(clientsTable.userId, userId)))
      .for("update");
    if (!existing) return null;

    // Keep the original subscriber identity before changing the client's phone.
    // Existing snapshots are authoritative and must not be rewritten.
    if (parsed.data.phone !== undefined && parsed.data.phone !== existing.phone) {
      await tx
        .update(appointmentsTable)
        .set({ subscriberPhone: existing.phone })
        .where(and(
          eq(appointmentsTable.userId, userId),
          eq(appointmentsTable.clientId, params.data.id),
          eq(appointmentsTable.coveredByPlan, true),
          isNull(appointmentsTable.subscriberPhone),
        ));
    }

    const [updated] = await tx
      .update(clientsTable)
      .set(parsed.data)
      .where(and(eq(clientsTable.id, params.data.id), eq(clientsTable.userId, userId)))
      .returning();

      // Propagate the saved name to this client's appointments, including older
      // public bookings that were not linked because their phone was formatted
      // differently. Keep explicitly named family bookings unchanged.
    if (parsed.data.name) {
        const normalizedPhone = existing.phone.replace(/\D/g, "");
      const legacyAppointmentByPhone = normalizedPhone.length >= 10
          ? and(
              isNull(appointmentsTable.clientId),
              eq(appointmentsTable.bookedForAnotherPerson, false),
              or(
                sql`regexp_replace(COALESCE(${appointmentsTable.subscriberPhone}, ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
                sql`regexp_replace(COALESCE(substring(${appointmentsTable.notes} from 'Tel:[[:space:]]*([^.]+)'), ''), '[^0-9]', '', 'g') = ${normalizedPhone}`,
              ),
            )
          : undefined;
      const updatedAppts = await tx
        .update(appointmentsTable)
          .set({ clientName: parsed.data.name, clientId: params.data.id })
        .where(and(
          eq(appointmentsTable.userId, userId),
            or(
              eq(appointmentsTable.clientId, params.data.id),
              ...(legacyAppointmentByPhone ? [legacyAppointmentByPhone] : []),
            ),
        ))
        .returning({ id: appointmentsTable.id });

      const apptIds = updatedAppts.map((a) => a.id).filter((id): id is number => id != null);
      if (apptIds.length > 0) {
        await tx
          .update(queueTable)
          .set({ clientName: parsed.data.name })
          .where(inArray(queueTable.appointmentId, apptIds));
      }
    }

    return updated;
  });

  if (!client) {
    res.status(404).json({ error: "Client not found" });
    return;
  }

  // Notify real-time queue listeners if the name was changed
  if (parsed.data.name) {
    broadcastQueueUpdate(userId);
  }

  res.json({ ...client, createdAt: client.createdAt.toISOString() });
});

router.delete("/clients/:id", requireActiveAuth, async (req, res): Promise<void> => {
  const params = DeleteClientParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const confirmation = DeleteClientBody.safeParse(req.body);
  if (!confirmation.success) {
    res.status(400).json({ error: confirmation.error.message });
    return;
  }
  const userId = req.session.userId!;
  const deletion = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(clientsTable)
      .where(and(eq(clientsTable.id, params.data.id), eq(clientsTable.userId, userId)))
      .for("update");
    if (!existing) return { kind: "not-found" as const };

    const latestImpact = await loadClientDeletionImpact(tx, userId, existing);
    if (latestImpact.snapshotToken !== confirmation.data.snapshotToken) {
      return { kind: "stale" as const };
    }

    // Snapshot the phone before the client row is removed. This preserves
    // history for older plan appointments that predate subscriber_phone.
    await tx
      .update(appointmentsTable)
      .set({ subscriberPhone: existing.phone })
      .where(and(
        eq(appointmentsTable.userId, userId),
        eq(appointmentsTable.clientId, params.data.id),
        eq(appointmentsTable.coveredByPlan, true),
        isNull(appointmentsTable.subscriberPhone),
      ));

    // If the responsible client's record is removed, let family bookings be
    // relinked to their own profiles on the next client-list read. When a
    // family profile itself is deleted, keep its old appointment links so the
    // backfill does not recreate the profile the user explicitly removed.
    if (existing.registrationSource !== "family_booking") {
      await tx
        .update(appointmentsTable)
        .set({ clientId: null })
        .where(and(
          eq(appointmentsTable.userId, userId),
          eq(appointmentsTable.clientId, params.data.id),
          eq(appointmentsTable.bookedForAnotherPerson, true),
        ));
    }

    await tx.delete(clientsTable)
      .where(and(eq(clientsTable.id, params.data.id), eq(clientsTable.userId, userId)));

    // Loyalty balances are keyed by phone and shared with family members.
    // Deleting one family profile must not erase that shared balance.
    if (latestImpact.loyaltyWillBeDeleted) {
      await tx.delete(loyaltyPointsTable)
        .where(and(
          eq(loyaltyPointsTable.userId, userId),
          eq(loyaltyPointsTable.clientPhone, existing.phone),
        ));
    }
    return { kind: "deleted" as const };
  });
  if (deletion.kind === "not-found") {
    res.status(404).json({ error: "Client not found" });
    return;
  }
  if (deletion.kind === "stale") {
    res.status(409).json({
      error: "Os dados associados ao cliente mudaram. Atualize o resumo antes de confirmar a exclusão.",
    });
    return;
  }
  res.sendStatus(204);
});

export default router;
