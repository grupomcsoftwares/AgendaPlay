import assert from "node:assert/strict";
import test from "node:test";
import {
  familyProfilesForPhone,
  upsertFamilyProfile,
  type FamilyProfile,
} from "./familyProfiles.ts";

const profiles: FamilyProfile[] = [
  { name: "Ana", lastName: "Silva", phone: "(11) 99999-1234", isPrimary: true },
  { name: "Lucas", lastName: "Silva", phone: "11999991234", isPrimary: false },
  { name: "Beatriz", lastName: "Souza", phone: "11999995678", isPrimary: true },
];

test("family member suggestions stay scoped to the responsible phone", () => {
  assert.deepEqual(
    familyProfilesForPhone(profiles, "11 99999-1234").map((profile) => profile.name),
    ["Ana", "Lucas"],
  );
});

test("the responsible person sorts before family profiles", () => {
  const reordered = [profiles[1]!, profiles[0]!];
  assert.deepEqual(
    familyProfilesForPhone(reordered, "11999991234").map((profile) => profile.name),
    ["Ana", "Lucas"],
  );
});

test("adding the same person with different casing and accents does not duplicate them", () => {
  const updated = upsertFamilyProfile(profiles, {
    name: "lucas",
    lastName: "Sílva",
    phone: "11999991234",
    isPrimary: false,
  });
  assert.equal(updated.length, profiles.length);
  assert.equal(familyProfilesForPhone(updated, profiles[0]!.phone).length, 2);
});

test("changing the primary person preserves other phone groups", () => {
  const updated = upsertFamilyProfile(profiles, {
    name: "Marina",
    lastName: "Silva",
    phone: "11999991234",
    isPrimary: true,
  });
  const samePhone = familyProfilesForPhone(updated, "11999991234");
  assert.deepEqual(samePhone.map((profile) => [profile.name, profile.isPrimary]), [
    ["Marina", true],
    ["Ana", false],
    ["Lucas", false],
  ]);
  assert.equal(familyProfilesForPhone(updated, "11999995678")[0]?.name, "Beatriz");
});
