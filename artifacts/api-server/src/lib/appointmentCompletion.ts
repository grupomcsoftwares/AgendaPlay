import { and, eq, inArray, sql } from "drizzle-orm";
import {
  appointmentsTable,
  clientsTable,
  db,
  loyaltyPointsTable,
} from "@workspace/db";
import { applyAppointmentLoyaltyOutcome } from "./appointmentLoyaltyOutcome.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Appointment = typeof appointmentsTable.$inferSelect;

const COMPLETABLE_STATUSES = ["pending", "confirmed", "in_progress"] as const;

export type CompleteAppointmentResult =
  | { appointment: Appointment; changed: boolean }
  | { error: "notfound" | "invalid_state"; changed: false };

function normalizePhone(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

export async function completeAppointmentAndAwardPointsInTx(
  tx: Tx,
  userId: string,
  appointmentId: number,
): Promise<CompleteAppointmentResult> {
  const [existing] = await tx
    .select()
    .from(appointmentsTable)
    .where(and(
      eq(appointmentsTable.id, appointmentId),
      eq(appointmentsTable.userId, userId),
    ))
    .for("update")
    .limit(1);

  if (!existing) return { error: "notfound", changed: false };
  if (existing.status === "completed") {
    return { appointment: existing, changed: false };
  }
  if (!COMPLETABLE_STATUSES.includes(existing.status as typeof COMPLETABLE_STATUSES[number])) {
    return { error: "invalid_state", changed: false };
  }

  const [linkedClient] = existing.clientId
    ? await tx
      .select({ phone: clientsTable.phone })
      .from(clientsTable)
      .where(and(
        eq(clientsTable.id, existing.clientId),
        eq(clientsTable.userId, userId),
      ))
      .limit(1)
    : [];
  const phoneMatch = existing.notes?.match(/Tel:\s*([^.]+)/);
  const clientPhone = normalizePhone(linkedClient?.phone) ||
    (phoneMatch ? normalizePhone(phoneMatch[1]) : "");
  const pointsToCredit = clientPhone ? existing.pendingLoyaltyPointsEarned : 0;

  const [appointment] = await tx
    .update(appointmentsTable)
    .set({
      status: "completed",
      loyaltyPointsEarned: pointsToCredit,
      pendingLoyaltyPointsEarned: 0,
    })
    .where(and(
      eq(appointmentsTable.id, appointmentId),
      eq(appointmentsTable.userId, userId),
      inArray(appointmentsTable.status, [...COMPLETABLE_STATUSES]),
    ))
    .returning();

  if (!appointment) return { error: "invalid_state", changed: false };

  await applyAppointmentLoyaltyOutcome({
    outcome: "completed",
    changed: true,
    clientPhone,
    pointsToCredit,
    creditPoints: async (phone, points) => {
      await tx
        .insert(loyaltyPointsTable)
        .values({ userId, clientPhone: phone, points })
        .onConflictDoUpdate({
          target: [loyaltyPointsTable.userId, loyaltyPointsTable.clientPhone],
          set: {
            points: sql`${loyaltyPointsTable.points} + ${points}`,
            updatedAt: new Date(),
          },
        });
    },
  });

  return { appointment, changed: true };
}
