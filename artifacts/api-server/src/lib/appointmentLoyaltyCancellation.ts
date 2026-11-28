import { and, eq, sql } from "drizzle-orm";
import {
  appointmentsTable,
  clientsTable,
  db,
  loyaltyPointsTable,
} from "@workspace/db";
import { appointmentLoyaltyCancellationDelta } from "./appointmentLoyaltyCancellationDelta.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Appointment = typeof appointmentsTable.$inferSelect;

function normalizePhone(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

export async function reverseCancelledAppointmentLoyaltyInTx(
  tx: Tx,
  appointment: Appointment,
): Promise<void> {
  const phoneMatch = appointment.notes?.match(/Tel:\s*([^.]+)/);
  const [linkedClient] = appointment.clientId
    ? await tx
      .select({ phone: clientsTable.phone })
      .from(clientsTable)
      .where(and(
        eq(clientsTable.id, appointment.clientId),
        eq(clientsTable.userId, appointment.userId),
      ))
      .limit(1)
    : [];
  const clientPhone = normalizePhone(linkedClient?.phone) ||
    (phoneMatch ? normalizePhone(phoneMatch[1]) : "");
  const pointDelta = appointmentLoyaltyCancellationDelta({
    pointsEarned: appointment.loyaltyPointsEarned,
    pointsRedeemed: appointment.loyaltyPointsRedeemed,
    pendingPointsEarned: appointment.pendingLoyaltyPointsEarned,
  });
  if (!clientPhone || pointDelta === 0) return;

  if (pointDelta > 0) {
    await tx
      .insert(loyaltyPointsTable)
      .values({
        userId: appointment.userId,
        clientPhone,
        points: pointDelta,
      })
      .onConflictDoUpdate({
        target: [loyaltyPointsTable.userId, loyaltyPointsTable.clientPhone],
        set: {
          points: sql`${loyaltyPointsTable.points} + ${pointDelta}`,
          updatedAt: new Date(),
        },
      });
    return;
  }

  await tx
    .update(loyaltyPointsTable)
    .set({
      points: sql`GREATEST(0, ${loyaltyPointsTable.points} + ${pointDelta})`,
      updatedAt: new Date(),
    })
    .where(and(
      eq(loyaltyPointsTable.userId, appointment.userId),
      eq(loyaltyPointsTable.clientPhone, clientPhone),
    ));
}
