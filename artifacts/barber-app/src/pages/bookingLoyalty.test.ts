import assert from "node:assert/strict";
import test from "node:test";
import {
  canRedeemPointsOnService,
  hasAdditionalPaidServiceAbovePoints,
  hasAvailableRedemptionPair,
} from "./bookingLoyalty.ts";

test("points can redeem a service that costs no more than their value", () => {
  assert.equal(canRedeemPointsOnService(10, 5), false);
  assert.equal(canRedeemPointsOnService(5.01, 5), false);
  assert.equal(canRedeemPointsOnService(5, 5), true);
  assert.equal(canRedeemPointsOnService(4.99, 5), true);
  assert.equal(canRedeemPointsOnService(0, 5), false);
  assert.equal(canRedeemPointsOnService(5, 0), false);
});

test("requires a separate, non-redeemed service priced above the points value", () => {
  assert.equal(
    hasAdditionalPaidServiceAbovePoints(
      [{ serviceId: 10, price: 5 }, { serviceId: 20, price: 15 }],
      10,
      5,
    ),
    true,
  );
  assert.equal(
    hasAdditionalPaidServiceAbovePoints(
      [{ serviceId: 10, price: 5 }, { serviceId: 20, price: 5 }],
      10,
      5,
    ),
    false,
  );
  assert.equal(
    hasAdditionalPaidServiceAbovePoints(
      [{ serviceId: 10, price: 5 }, { serviceId: 20, price: 15, redeemed: true }],
      10,
      5,
    ),
    false,
  );
});

test("shows points only when the catalog contains a compatible service pair", () => {
  const catalog = [
    { serviceId: 10, price: 5 },
    { serviceId: 20, price: 15 },
  ];
  assert.equal(hasAvailableRedemptionPair(catalog, 5), true);
  assert.equal(hasAvailableRedemptionPair([{ serviceId: 10, price: 5 }], 5), false);
  assert.equal(hasAvailableRedemptionPair([{ serviceId: 20, price: 15 }], 5), false);
  assert.equal(hasAvailableRedemptionPair(catalog, 5, [[10, 20]]), false);
});
