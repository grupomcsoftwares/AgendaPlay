import assert from "node:assert/strict";
import test from "node:test";
import { buildClientDeletionImpact } from "./clientDeletionImpact.ts";

const now = new Date("2026-12-15T12:00:00.000Z");
const baseInput = {
  client: {
    name: "Ana Silva",
    phone: "(11) 99999-1234",
    registrationSource: "barber_panel",
  },
  appointments: [
    { id: 1, scheduledAt: new Date("2026-12-14T12:00:00.000Z"), status: "completed" },
    { id: 2, scheduledAt: new Date("2026-12-16T12:00:00.000Z"), status: "pending" },
  ],
  loyaltyBalances: [{
    clientPhone: "11999991234",
    points: 125,
    updatedAt: new Date("2026-12-10T12:00:00.000Z"),
  }],
  otherProfilesWithPhone: 1,
  activeSubscriptions: [
    {
      id: 3,
      planName: "Plano mensal",
      expiresAt: new Date("2027-01-10T12:00:00.000Z"),
      creditsRemaining: 4,
    },
  ],
  now,
};

test("summarizes appointments and preserves shared points and active subscriptions", () => {
  const impact = buildClientDeletionImpact(baseInput);

  assert.equal(impact.upcomingAppointments, 1);
  assert.equal(impact.historicalAppointments, 1);
  assert.equal(impact.loyaltyBalances[0]?.points, 125);
  assert.equal(impact.loyaltyWillBeDeleted, false);
  assert.equal(impact.otherProfilesWithPhone, 1);
  assert.equal(impact.activeSubscriptions[0]?.planName, "Plano mensal");
});

test("reports no associated data for an empty client profile", () => {
  const impact = buildClientDeletionImpact({
    ...baseInput,
    appointments: [],
    loyaltyBalances: [],
    otherProfilesWithPhone: 0,
    activeSubscriptions: [],
  });

  assert.equal(impact.upcomingAppointments, 0);
  assert.equal(impact.historicalAppointments, 0);
  assert.equal(impact.loyaltyBalances.length, 0);
  assert.equal(impact.loyaltyWillBeDeleted, false);
  assert.equal(impact.activeSubscriptions.length, 0);
});

test("marks the exact unshared loyalty balance for removal", () => {
  const impact = buildClientDeletionImpact({
    ...baseInput,
    otherProfilesWithPhone: 0,
    loyaltyBalances: [{
      clientPhone: "(11) 99999-1234",
      points: 125,
      updatedAt: new Date("2026-12-10T12:00:00.000Z"),
    }],
  });

  assert.equal(impact.loyaltyWillBeDeleted, true);
  assert.equal(impact.loyaltyBalances[0]?.willBeDeleted, true);
});

test("preserves a differently formatted balance when the existing delete rule will not match it", () => {
  const impact = buildClientDeletionImpact({
    ...baseInput,
    otherProfilesWithPhone: 0,
    loyaltyBalances: [{
      clientPhone: "11999991234",
      points: 125,
      updatedAt: new Date("2026-12-10T12:00:00.000Z"),
    }],
  });

  assert.equal(impact.loyaltyWillBeDeleted, false);
  assert.equal(impact.loyaltyBalances[0]?.willBeDeleted, false);
});

test("changes the confirmation token when related appointment data changes", () => {
  const original = buildClientDeletionImpact(baseInput);
  const changed = buildClientDeletionImpact({
    ...baseInput,
    appointments: [
      ...baseInput.appointments,
      { id: 4, scheduledAt: new Date("2026-12-20T12:00:00.000Z"), status: "pending" },
    ],
  });

  assert.notEqual(changed.snapshotToken, original.snapshotToken);
});

test("changes the confirmation token when subscription state changes", () => {
  const original = buildClientDeletionImpact(baseInput);
  const changed = buildClientDeletionImpact({
    ...baseInput,
    activeSubscriptions: [{
      ...baseInput.activeSubscriptions[0]!,
      creditsRemaining: 2,
    }],
  });

  assert.notEqual(changed.snapshotToken, original.snapshotToken);
});
