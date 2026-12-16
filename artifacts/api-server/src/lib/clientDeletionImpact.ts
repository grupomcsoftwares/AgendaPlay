import { createHash } from "node:crypto";

const TERMINAL_APPOINTMENT_STATUSES = new Set([
  "cancelled",
  "no_show",
  "payment_rejected",
  "completed",
]);

export type ClientDeletionImpactInput = {
  client: {
    name: string;
    phone: string;
    registrationSource: string;
  };
  appointments: Array<{
    id: number;
    scheduledAt: Date;
    status: string;
  }>;
  loyaltyBalances: Array<{
    clientPhone: string;
    points: number;
    updatedAt: Date;
  }>;
  otherProfilesWithPhone: number;
  activeSubscriptions: Array<{
    id: number;
    planName: string | null;
    expiresAt: Date | null;
    creditsRemaining: number | null;
  }>;
  now?: Date;
};

export function buildClientDeletionImpact(input: ClientDeletionImpactInput) {
  const now = input.now ?? new Date();
  const appointments = [...input.appointments].sort((a, b) => a.id - b.id);
  const activeSubscriptions = [...input.activeSubscriptions].sort((a, b) => a.id - b.id);
  const upcomingAppointments = appointments.filter((appointment) =>
    appointment.scheduledAt.getTime() > now.getTime() &&
    !TERMINAL_APPOINTMENT_STATUSES.has(appointment.status),
  ).length;
  const loyaltyBalances = [...input.loyaltyBalances]
    .sort((a, b) => a.clientPhone.localeCompare(b.clientPhone));
  const loyaltyWillBeDeleted = input.otherProfilesWithPhone === 0 &&
    loyaltyBalances.some((balance) => balance.clientPhone === input.client.phone);

  const snapshot = {
    client: [
      input.client.name,
      input.client.phone,
      input.client.registrationSource,
    ],
    appointments: appointments.map((appointment) => [
      appointment.id,
      appointment.scheduledAt.toISOString(),
      appointment.status,
    ]),
    loyaltyBalances: loyaltyBalances.map((balance) => [
      balance.clientPhone,
      balance.points,
      balance.updatedAt.toISOString(),
    ]),
    otherProfilesWithPhone: input.otherProfilesWithPhone,
    activeSubscriptions: activeSubscriptions.map((subscription) => [
      subscription.id,
      subscription.planName,
      subscription.expiresAt?.toISOString() ?? null,
      subscription.creditsRemaining,
    ]),
  };
  const snapshotToken = createHash("sha256")
    .update(JSON.stringify(snapshot))
    .digest("hex");

  return {
    clientName: input.client.name,
    phone: input.client.phone,
    upcomingAppointments,
    historicalAppointments: appointments.length - upcomingAppointments,
    loyaltyBalances: loyaltyBalances.map((balance) => ({
      clientPhone: balance.clientPhone,
      points: balance.points,
      willBeDeleted: input.otherProfilesWithPhone === 0 &&
        balance.clientPhone === input.client.phone,
    })),
    loyaltyWillBeDeleted,
    otherProfilesWithPhone: input.otherProfilesWithPhone,
    activeSubscriptions: activeSubscriptions.map((subscription) => ({
      id: subscription.id,
      planName: subscription.planName,
      expiresAt: subscription.expiresAt?.toISOString() ?? null,
      creditsRemaining: subscription.creditsRemaining,
    })),
    snapshotToken,
  };
}
