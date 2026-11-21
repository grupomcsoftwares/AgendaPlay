import assert from "node:assert/strict";
import test from "node:test";
import { getScheduledServiceDuration } from "./smartSlotDuration.ts";

test("smart scheduling reduces a 35-minute service to 30 minutes", () => {
  assert.equal(getScheduledServiceDuration(35, true), 30);
});

test("standard scheduling keeps the configured duration", () => {
  assert.equal(getScheduledServiceDuration(35, false), 35);
});

test("smart scheduling never reduces a service below five minutes", () => {
  assert.equal(getScheduledServiceDuration(5, true), 5);
  assert.equal(getScheduledServiceDuration(8, true), 5);
});

test("smart scheduling saving applies after combo time discounts", () => {
  const durationAfterComboDiscount = Math.max(5, 40 - 5);
  assert.equal(getScheduledServiceDuration(durationAfterComboDiscount, true), 30);
});
