export const SMART_SLOT_TIME_SAVING_MINUTES = 5;

export function getScheduledServiceDuration(
  durationMinutes: number,
  smartSlotsEnabled: boolean,
): number {
  if (!smartSlotsEnabled) return durationMinutes;
  return Math.max(5, durationMinutes - SMART_SLOT_TIME_SAVING_MINUTES);
}
