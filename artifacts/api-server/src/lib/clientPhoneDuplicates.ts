export function duplicatePhoneConfirmationMatches(
  existingClientIds: number[],
  confirmedClientIds: number[],
): boolean {
  const existing = [...new Set(existingClientIds)].sort((a, b) => a - b);
  const confirmed = [...new Set(confirmedClientIds)].sort((a, b) => a - b);

  return existing.length === confirmed.length &&
    existing.every((clientId, index) => clientId === confirmed[index]);
}
