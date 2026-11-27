import assert from "node:assert/strict";
import test from "node:test";
import {
  findAvailableSlotStarts,
  getFlexibleSlotDuration,
} from "./smartSlotDuration.ts";

const schedule = {
  openMinute: 9 * 60,
  closeMinute: 18 * 60,
  lunchStartMinute: 12 * 60,
  lunchEndMinute: 13 * 60,
};

test("normal duration is preserved even when smart scheduling is enabled", () => {
  assert.equal(getFlexibleSlotDuration({
    ...schedule,
    durationMinutes: 35,
    smartSlotsEnabled: true,
    requestedStartMinute: 9 * 60,
    hasNormalAvailableSlot: true,
    blockedIntervals: [],
  }), 35);
});

test("smart scheduling uses five-minute flexibility only when no normal slot exists", () => {
  assert.equal(getFlexibleSlotDuration({
    ...schedule,
    durationMinutes: 35,
    smartSlotsEnabled: true,
    requestedStartMinute: 9 * 60,
    hasNormalAvailableSlot: false,
    blockedIntervals: [[9 * 60 + 30, 10 * 60]],
  }), 30);
});

test("smart scheduling does not shorten when another normal opening exists", () => {
  assert.equal(getFlexibleSlotDuration({
    ...schedule,
    durationMinutes: 35,
    smartSlotsEnabled: true,
    requestedStartMinute: 9 * 60,
    hasNormalAvailableSlot: true,
    blockedIntervals: [[9 * 60 + 30, 10 * 60]],
  }), null);
});

test("standard scheduling never shortens a service", () => {
  assert.equal(getFlexibleSlotDuration({
    ...schedule,
    durationMinutes: 35,
    smartSlotsEnabled: false,
    requestedStartMinute: 9 * 60,
    hasNormalAvailableSlot: false,
    blockedIntervals: [[9 * 60 + 30, 10 * 60]],
  }), null);
});

test("flexibility shortens by no more than five minutes and keeps at least five", () => {
  assert.equal(getFlexibleSlotDuration({
    ...schedule,
    durationMinutes: 8,
    smartSlotsEnabled: true,
    requestedStartMinute: 9 * 60,
    hasNormalAvailableSlot: false,
    blockedIntervals: [[9 * 60 + 5, 10 * 60]],
  }), 5);
  assert.equal(getFlexibleSlotDuration({
    ...schedule,
    durationMinutes: 5,
    smartSlotsEnabled: true,
    requestedStartMinute: 9 * 60,
    hasNormalAvailableSlot: false,
    blockedIntervals: [[9 * 60 + 3, 10 * 60]],
  }), null);
});

test("a reduced service is rejected if it overlaps an appointment or lunch", () => {
  assert.equal(getFlexibleSlotDuration({
    ...schedule,
    durationMinutes: 35,
    smartSlotsEnabled: true,
    requestedStartMinute: 9 * 60,
    hasNormalAvailableSlot: false,
    blockedIntervals: [[9 * 60 + 29, 10 * 60]],
  }), null);
  assert.equal(getFlexibleSlotDuration({
    ...schedule,
    durationMinutes: 35,
    smartSlotsEnabled: true,
    requestedStartMinute: 11 * 60 + 35,
    hasNormalAvailableSlot: false,
    blockedIntervals: [],
  }), null);
});

test("slot search finds normal appointments at five-minute boundaries", () => {
  assert.deepEqual(findAvailableSlotStarts({
    ...schedule,
    durationMinutes: 35,
    blockedIntervals: [[9 * 60, 9 * 60 + 30]],
    firstStartMinute: 9 * 60,
    stepMinutes: 5,
  }).slice(0, 2), [9 * 60 + 30, 9 * 60 + 35]);
});
