export type AppointmentLoyaltyOutcome = "completed" | "no_show";

interface ApplyAppointmentLoyaltyOutcomeOptions {
  outcome: AppointmentLoyaltyOutcome;
  changed: boolean;
  clientPhone?: string | null;
  pointsToCredit?: number;
  creditPoints?: (clientPhone: string, points: number) => Promise<void>;
  resetBalance?: (clientPhone: string) => Promise<void>;
}

/**
 * A newly completed appointment credits only its own pending points.
 * A newly recorded no-show clears the client's accumulated balance.
 */
export async function applyAppointmentLoyaltyOutcome({
  outcome,
  changed,
  clientPhone,
  pointsToCredit = 0,
  creditPoints,
  resetBalance,
}: ApplyAppointmentLoyaltyOutcomeOptions): Promise<boolean> {
  if (!changed || !clientPhone) return false;

  if (outcome === "completed") {
    if (pointsToCredit <= 0) return false;
    if (!creditPoints) {
      throw new Error("A points credit callback is required for a completed appointment.");
    }
    await creditPoints(clientPhone, pointsToCredit);
    return true;
  }

  if (!resetBalance) {
    throw new Error("A balance reset callback is required for a new no-show.");
  }

  await resetBalance(clientPhone);
  return true;
}
