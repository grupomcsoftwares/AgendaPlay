import test from "node:test";
import assert from "node:assert/strict";
import {
  duplicatePhoneConfirmationKey,
  getPointsForPhone,
  normalizeClientPhone,
  splitClientAppointments,
} from "./clientProfileUtils.ts";

test("normalizes phone formatting to digits", () => {
  assert.equal(normalizeClientPhone("+55 (11) 99999-1234"), "5511999991234");
});

test("duplicate confirmation is tied to the normalized phone and exact sorted client IDs", () => {
  assert.equal(
    duplicatePhoneConfirmationKey("(11) 99999-1234", [9, 3, 9]),
    duplicatePhoneConfirmationKey("11999991234", [3, 9]),
  );
  assert.notEqual(
    duplicatePhoneConfirmationKey("(11) 99999-1234", [3, 9]),
    duplicatePhoneConfirmationKey("(11) 98888-1234", [3, 9]),
  );
});

test("separates upcoming appointments from history and sorts both lists", () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  const appointments = [
    { id: 1, scheduledAt: "2026-12-15T13:00:00.000Z" },
    { id: 2, scheduledAt: "2026-12-14T13:00:00.000Z" },
    { id: 3, scheduledAt: "2026-12-16T13:00:00.000Z" },
    { id: 4, scheduledAt: "2026-12-13T13:00:00.000Z" },
  ];

  const result = splitClientAppointments(appointments, now);

  assert.deepEqual(result.upcoming.map(({ id }) => id), [1, 3]);
  assert.deepEqual(result.history.map(({ id }) => id), [2, 4]);
});

test("returns an empty appointment split safely", () => {
  assert.deepEqual(splitClientAppointments([], new Date()), {
    upcoming: [],
    history: [],
  });
});

test("matches shared loyalty balance by normalized phone without adding duplicate rows", () => {
  const balances = [
    { clientPhone: "55 (11) 99999-1234", points: 80 },
    { clientPhone: "5511999991234", points: 65 },
  ];

  assert.equal(getPointsForPhone(balances, "+55 11 99999-1234"), 65);
  assert.equal(getPointsForPhone([], "5511999991234"), 0);
});
