import assert from "node:assert/strict";
import test from "node:test";
import { appointmentLoyaltyCancellationDelta } from "./appointmentLoyaltyCancellationDelta.ts";

test("cancelling an appointment removes only its earned points", () => {
  const existingBalance = 23;
  const delta = appointmentLoyaltyCancellationDelta({
    pointsEarned: 6,
    pointsRedeemed: 0,
  });

  assert.equal(existingBalance + delta, 17);
});

test("cancelling an appointment returns only the points it redeemed", () => {
  assert.equal(
    appointmentLoyaltyCancellationDelta({ pointsEarned: 0, pointsRedeemed: 4 }),
    4,
  );
});

test("cancelling discards pending earned points without changing the shared balance", () => {
  assert.equal(
    appointmentLoyaltyCancellationDelta({
      pointsEarned: 0,
      pointsRedeemed: 0,
      pendingPointsEarned: 18,
    }),
    0,
  );
});

test("cancelling appointments separately preserves points from the remaining booking", () => {
  const balance = 13;
  const firstCancellation = appointmentLoyaltyCancellationDelta({
    pointsEarned: 5,
    pointsRedeemed: 0,
  });
  const secondBookingPoints = 8;

  assert.equal(balance + firstCancellation, secondBookingPoints);
});
