export const SMART_SLOT_TIME_SAVING_MINUTES = 5;

export type AppointmentInterval = [number, number];

export interface SlotSearchOptions {
  durationMinutes: number;
  openMinute: number;
  closeMinute: number;
  lunchStartMinute: number;
  lunchEndMinute: number;
  blockedIntervals: AppointmentInterval[];
  firstStartMinute?: number;
  stepMinutes?: number;
}

export function findAvailableSlotStarts({
  durationMinutes,
  openMinute,
  closeMinute,
  lunchStartMinute,
  lunchEndMinute,
  blockedIntervals,
  firstStartMinute = openMinute,
  stepMinutes = 5,
}: SlotSearchOptions): number[] {
  const starts: number[] = [];
  const step = Math.max(1, stepMinutes);
  const first = Math.max(openMinute, Math.ceil(firstStartMinute / step) * step);
  const hasLunch = lunchEndMinute > lunchStartMinute;

  for (let start = first; start + durationMinutes <= closeMinute; start += step) {
    const end = start + durationMinutes;
    const overlapsLunch = hasLunch && start < lunchEndMinute && end > lunchStartMinute;
    const overlapsAppointment = blockedIntervals.some(
      ([blockedStart, blockedEnd]) => start < blockedEnd && end > blockedStart,
    );
    if (!overlapsLunch && !overlapsAppointment) starts.push(start);
  }

  return starts;
}

export interface FlexibleSlotDurationOptions extends SlotSearchOptions {
  smartSlotsEnabled: boolean;
  requestedStartMinute: number;
  hasNormalAvailableSlot: boolean;
}

export function getFlexibleSlotDuration({
  durationMinutes,
  smartSlotsEnabled,
  requestedStartMinute,
  hasNormalAvailableSlot,
  openMinute,
  closeMinute,
  lunchStartMinute,
  lunchEndMinute,
  blockedIntervals,
}: FlexibleSlotDurationOptions): number | null {
  const fits = (duration: number) => findAvailableSlotStarts({
    durationMinutes: duration,
    openMinute,
    closeMinute,
    lunchStartMinute,
    lunchEndMinute,
    blockedIntervals,
    firstStartMinute: requestedStartMinute,
    stepMinutes: 1,
  }).includes(requestedStartMinute);

  if (fits(durationMinutes)) return durationMinutes;
  if (!smartSlotsEnabled || hasNormalAvailableSlot) return null;

  const flexibleDuration = Math.max(5, durationMinutes - SMART_SLOT_TIME_SAVING_MINUTES);
  return flexibleDuration < durationMinutes && fits(flexibleDuration)
    ? flexibleDuration
    : null;
}
