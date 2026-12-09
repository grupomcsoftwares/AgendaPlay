import { and, desc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db, appointmentsTable, clientsTable } from "@workspace/db";
import { normalizeAppointmentClientName } from "./appointmentClientName.js";

function getResponsiblePhone(notes: string | null, subscriberPhone: string | null): string {
  const fromNotes = notes?.match(/Tel:\s*([^.]+)/)?.[1] ?? "";
  return (fromNotes || subscriberPhone || "").replace(/\D/g, "");
}

export async function backfillFamilyBookingClients(userId: string): Promise<void> {
  const familyAppointmentsNeedingClient = await db
    .select({
      id: appointmentsTable.id,
      clientName: appointmentsTable.clientName,
      notes: appointmentsTable.notes,
      subscriberPhone: appointmentsTable.subscriberPhone,
      clientId: appointmentsTable.clientId,
    })
    .from(appointmentsTable)
    .leftJoin(
      clientsTable,
      and(
        eq(clientsTable.id, appointmentsTable.clientId),
        eq(clientsTable.userId, userId),
      ),
    )
    .where(and(
      eq(appointmentsTable.userId, userId),
      eq(appointmentsTable.bookedForAnotherPerson, true),
      or(
        isNull(appointmentsTable.clientId),
        and(
          isNotNull(clientsTable.id),
          sql`(
            COALESCE(${clientsTable.registrationSource}, 'unknown') <> 'family_booking'
            AND lower(trim(COALESCE(${clientsTable.name}, ''))) <> lower(trim(${appointmentsTable.clientName}))
          )`,
        ),
      ),
    ));

  if (familyAppointmentsNeedingClient.length === 0) return;

  await db.transaction(async (tx) => {
    for (const appointment of familyAppointmentsNeedingClient) {
      const phone = getResponsiblePhone(appointment.notes, appointment.subscriberPhone);
      const normalizedName = normalizeAppointmentClientName(appointment.clientName);
      if (phone.length < 10 || !normalizedName) continue;

      await tx.execute(sql`
        SELECT pg_advisory_xact_lock(
          742006,
          hashtext(${`${userId}:${phone}:${normalizedName}`})
        )
      `);

      const [current] = await tx
        .select({ clientId: appointmentsTable.clientId })
        .from(appointmentsTable)
        .where(and(
          eq(appointmentsTable.id, appointment.id),
          eq(appointmentsTable.userId, userId),
        ))
        .for("update");
      if (!current) continue;
      if (current.clientId != null) {
        const [linkedClient] = await tx
          .select({
            name: clientsTable.name,
            registrationSource: clientsTable.registrationSource,
          })
          .from(clientsTable)
          .where(and(
            eq(clientsTable.id, current.clientId),
            eq(clientsTable.userId, userId),
          ));
        if (
          linkedClient?.registrationSource === "family_booking" ||
          (linkedClient && normalizeAppointmentClientName(linkedClient.name) === normalizedName)
        ) continue;
      }

      const phoneClients = await tx
        .select({
          id: clientsTable.id,
          name: clientsTable.name,
          registrationSource: clientsTable.registrationSource,
          createdAt: clientsTable.createdAt,
        })
        .from(clientsTable)
        .where(and(
          eq(clientsTable.userId, userId),
          sql`regexp_replace(COALESCE(${clientsTable.phone}, ''), '[^0-9]', '', 'g') = ${phone}`,
        ))
        .orderBy(desc(clientsTable.createdAt), desc(clientsTable.id));

      const matchingClient = phoneClients.find((client) =>
        client.registrationSource === "family_booking" &&
        normalizeAppointmentClientName(client.name) === normalizedName
      ) ?? phoneClients.find((client) =>
        normalizeAppointmentClientName(client.name) === normalizedName
      );
      const clientId = matchingClient?.id ?? (await tx
        .insert(clientsTable)
        .values({
          userId,
          name: appointment.clientName,
          phone,
          registrationSource: "family_booking",
        })
        .returning({ id: clientsTable.id }))[0]?.id;

      if (clientId) {
        await tx
          .update(appointmentsTable)
          .set({ clientId })
          .where(and(
            eq(appointmentsTable.id, appointment.id),
            eq(appointmentsTable.userId, userId),
          ));
      }
    }
  });
}
