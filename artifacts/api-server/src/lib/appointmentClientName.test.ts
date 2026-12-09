import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeAppointmentClientName,
  resolveAppointmentClientName,
} from "./appointmentClientName.ts";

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

test("uses the barbershop client record for the account holder", () => {
  assert.equal(
    resolveAppointmentClientName("vitor lima", "Vitor Lima", false),
    "Vitor Lima",
  );
});

test("preserves the entered name when booking for another person", () => {
  assert.equal(
    resolveAppointmentClientName("Lucas Gabriel", "Vitor Lima", true),
    "Lucas Gabriel",
  );
});

test("uses the saved spelling for a matching family profile", () => {
  assert.equal(
    resolveAppointmentClientName("daniel da cruz santos daniel", "Daniel da Cruz Santos Daniel", true),
    "Daniel da Cruz Santos Daniel",
  );
});

test("uses the entered name when no barbershop client record exists", () => {
  assert.equal(
    resolveAppointmentClientName("vitor lima", null, false),
    "vitor lima",
  );
});
