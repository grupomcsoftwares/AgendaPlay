export function normalizeAppointmentClientName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function resolveAppointmentClientName(
  submittedName: string,
  registeredName: string | null | undefined,
  bookedForAnotherPerson: boolean,
): string {
  if (bookedForAnotherPerson) {
    return registeredName &&
      normalizeAppointmentClientName(registeredName) === normalizeAppointmentClientName(submittedName)
      ? registeredName
      : submittedName.trim();
  }
  return registeredName?.trim() || submittedName.trim();
}
