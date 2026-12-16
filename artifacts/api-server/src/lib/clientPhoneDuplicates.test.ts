import test from "node:test";
import assert from "node:assert/strict";
import { duplicatePhoneConfirmationMatches } from "./clientPhoneDuplicates.ts";

test("accepts the exact set of duplicate records regardless of ordering", () => {
  assert.equal(duplicatePhoneConfirmationMatches([8, 3], [3, 8]), true);
});

test("rejects when a matching record appears or disappears after confirmation", () => {
  assert.equal(duplicatePhoneConfirmationMatches([3, 8, 12], [3, 8]), false);
  assert.equal(duplicatePhoneConfirmationMatches([3], [3, 8]), false);
});

test("treats repeated submitted IDs as one explicit confirmation", () => {
  assert.equal(duplicatePhoneConfirmationMatches([3, 8], [8, 3, 8]), true);
});
