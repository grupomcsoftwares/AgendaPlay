import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAppointmentClientName } from "./appointmentClientName.ts";

test("normalizes accents, casing, punctuation, and repeated spaces", () => {
  assert.equal(normalizeAppointmentClientName("  José  Carneiro "), "jose carneiro");
  assert.equal(normalizeAppointmentClientName("JOSE-CARNEIRO"), "jose carneiro");
});

test("keeps distinct client names distinct", () => {
  assert.notEqual(
    normalizeAppointmentClientName("João Lucas"),
    normalizeAppointmentClientName("João Lucca"),
  );
});
