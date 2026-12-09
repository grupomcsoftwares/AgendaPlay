export interface FamilyAppointmentRecord {
  bookedForAnotherPerson?: boolean;
  notes?: string | null;
  clientPhone?: string | null;
}

export function isFamilyMemberAppointment(bookedForAnotherPerson?: boolean): boolean {
  return bookedForAnotherPerson === true;
}

export function extractResponsiblePhone(notes: string | null | undefined): string {
  const match = notes?.match(/Tel:\s*([^.]+)/i);
  return match?.[1]?.replace(/\D/g, "") ?? "";
}

function appointmentPhone(appointment: FamilyAppointmentRecord): string {
  return extractResponsiblePhone(appointment.notes) || appointment.clientPhone?.replace(/\D/g, "") || "";
}

export function familyGroupPhones(
  appointments: readonly FamilyAppointmentRecord[],
): Set<string> {
  const phones = new Set<string>();
  for (const appointment of appointments) {
    if (!appointment.bookedForAnotherPerson) continue;
    const phone = appointmentPhone(appointment);
    if (phone) phones.add(phone);
  }
  return phones;
}

export function familyGroupPhone(
  appointment: FamilyAppointmentRecord,
  groupPhones: ReadonlySet<string>,
): string | null {
  const phone = appointmentPhone(appointment);
  return phone && groupPhones.has(phone) ? phone : null;
}

export function familyGroupColor(phone: string): string {
  let hash = 2166136261;
  for (const digit of phone.replace(/\D/g, "")) {
    hash ^= digit.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `hsl(${(hash >>> 0) % 360} 82% 64%)`;
}

export function familyGroupTooltip(bookedByName?: string | null): string {
  const name = bookedByName?.trim();
  return name
    ? `Agendamento feito por ${name}`
    : "Agendamento do mesmo grupo familiar";
}
