import assert from "node:assert/strict";
import test from "node:test";
import {
  familyGroupColor,
  familyGroupPhone,
  familyGroupPhones,
  familyGroupTooltip,
  isFamilyMemberAppointment,
  type FamilyAppointmentRecord,
} from "./familyGroupIndicator.ts";

test("a family booking marks the primary booking with the same phone", () => {
  const appointments: FamilyAppointmentRecord[] = [
    { bookedForAnotherPerson: false, clientPhone: "(11) 99999-1234" },
    { bookedForAnotherPerson: true, notes: "Tel: 11999991234. " },
  ];
  const phones = familyGroupPhones(appointments);

  assert.equal(familyGroupPhone(appointments[0]!, phones), "11999991234");
  assert.equal(familyGroupPhone(appointments[1]!, phones), "11999991234");
});

test("three appointments for one family each receive the group marker", () => {
  const appointments: FamilyAppointmentRecord[] = [
    { bookedForAnotherPerson: false, notes: "Tel: 11999991234. " },
    { bookedForAnotherPerson: true, notes: "Tel: 11999991234. " },
    { bookedForAnotherPerson: true, notes: "Tel: 11999991234. " },
  ];
  const phones = familyGroupPhones(appointments);

  assert.equal(appointments.filter((appointment) => familyGroupPhone(appointment, phones)).length, 3);
});

test("different phone numbers receive different family colors", () => {
  assert.notEqual(familyGroupColor("11999991234"), familyGroupColor("21999995678"));
});

test("regular appointments remain unmarked without a family booking", () => {
  const appointment = { bookedForAnotherPerson: false, notes: "Tel: 11999991234. " };
  assert.equal(familyGroupPhone(appointment, familyGroupPhones([appointment])), null);
});

test("only family-member appointments should show the family icon", () => {
  assert.equal(isFamilyMemberAppointment(true), true);
  assert.equal(isFamilyMemberAppointment(false), false);
  assert.equal(isFamilyMemberAppointment(undefined), false);
});

test("family tooltip names the person who booked", () => {
  assert.equal(
    familyGroupTooltip(" José Carneiro "),
    "Agendamento feito por José Carneiro",
  );
  assert.equal(
    familyGroupTooltip(null),
    "Agendamento do mesmo grupo familiar",
  );
});
