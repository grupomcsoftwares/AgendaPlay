export interface AppointmentLoyaltyCancellationInput {
  pointsEarned: number;
  pointsRedeemed: number;
  pendingPointsEarned?: number;
}

/**
 * Reverses only points already applied for this appointment.
 * Pending earned points are discarded on cancellation, not debited from the
 * shared balance. A positive result returns redeemed points.
 */
export function appointmentLoyaltyCancellationDelta({
  pointsEarned,
  pointsRedeemed,
}: AppointmentLoyaltyCancellationInput): number {
  return pointsRedeemed - pointsEarned;
}
