import assert from "node:assert/strict";
import test from "node:test";
import { calculateBookingLoyaltyPoints } from "./pixLoyalty.ts";

const loyaltyConfig = {
  enabled: true,
  pointsPerReal: 2,
  pointsPerRedemptionUnit: 100,
  prepaymentBonusPoints: 15,
};

test("public on-site booking holds earned points until service completion", () => {
  const points = calculateBookingLoyaltyPoints({
    loyaltyConfig,
    servicePrice: 100,
    isAdminBooking: false,
    hasClientPhone: true,
    awaitingPixApproval: false,
    pointsRedeemed: 0,
  });

  assert.deepEqual(points, {
    pointsEarned: 200,
    pendingPointsEarned: 200,
  });
});

test("Pix booking keeps normal points and bonus pending until service completion", () => {
  const points = calculateBookingLoyaltyPoints({
    loyaltyConfig,
    servicePrice: 100,
    isAdminBooking: false,
    hasClientPhone: true,
    awaitingPixApproval: true,
    pointsRedeemed: 0,
  });

  assert.deepEqual(points, {
    pointsEarned: 215,
    pendingPointsEarned: 215,
  });
});

test("admin bookings do not earn client loyalty points", () => {
  const points = calculateBookingLoyaltyPoints({
    loyaltyConfig,
    servicePrice: 100,
    isAdminBooking: true,
    hasClientPhone: true,
    awaitingPixApproval: false,
    pointsRedeemed: 0,
  });

  assert.deepEqual(points, { pointsEarned: 0, pendingPointsEarned: 0 });
});

test("booking does not earn points when loyalty is unavailable", () => {
  const points = calculateBookingLoyaltyPoints({
    loyaltyConfig: { ...loyaltyConfig, enabled: false },
    servicePrice: 100,
    isAdminBooking: false,
    hasClientPhone: true,
    awaitingPixApproval: true,
    pointsRedeemed: 0,
  });

  assert.deepEqual(points, {
    pointsEarned: 0,
    pendingPointsEarned: 0,
  });
});