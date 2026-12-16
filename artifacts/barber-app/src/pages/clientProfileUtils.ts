export type ScheduledClientAppointment = {
  scheduledAt: string;
};

export function normalizeClientPhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function duplicatePhoneConfirmationKey(phone: string, clientIds: number[]): string {
  const normalizedPhone = normalizeClientPhone(phone);
  const sortedIds = [...new Set(clientIds)].sort((a, b) => a - b);
  return normalizedPhone && sortedIds.length > 0
    ? `${normalizedPhone}:${sortedIds.join(",")}`
    : "";
}

export function splitClientAppointments<T extends ScheduledClientAppointment>(
  appointments: T[],
  now = new Date(),
): { upcoming: T[]; history: T[] } {
  const nowTime = now.getTime();
  const upcoming: T[] = [];
  const history: T[] = [];

  for (const appointment of appointments) {
    if (new Date(appointment.scheduledAt).getTime() >= nowTime) {
      upcoming.push(appointment);
    } else {
      history.push(appointment);
    }
  }

  upcoming.sort((a, b) => (
    new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime()
  ));
  history.sort((a, b) => (
    new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime()
  ));

  return { upcoming, history };
}

export function getPointsForPhone(
  balances: Array<{ clientPhone: string; points: number }> | undefined,
  phone: string,
): number {
  const normalizedPhone = phone.replace(/\D/g, "");
  if (!normalizedPhone || !balances?.length) return 0;

  const matches = balances.filter(
    (balance) => balance.clientPhone.replace(/\D/g, "") === normalizedPhone,
  );
  return matches.find((balance) => balance.clientPhone === normalizedPhone)?.points
    ?? matches[0]?.points
    ?? 0;
}
