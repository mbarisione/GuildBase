import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError } from "../../../shared/domain/app-error.ts";
import {
  assertCompletionFlag,
  assertEditorTimeSupplied,
  assertEnrollmentFlag,
  assertHistoricTimeUnchanged,
  assertPreflight,
  assertReservation,
  assertRole,
  assertSuggestedTime,
  COMMAND_PATHS,
  derivedSlot,
  isCommandPath,
  isRole,
  isText,
  isTime,
  requiresDungeon,
  requiresFiveSeatDungeon,
  requiresSlot,
  requiresVerifiedCharacter,
} from "./command-rules.ts";
import {
  HISTORIC_TIME_FIXED,
  INVALID_COMPLETION,
  INVALID_EDIT_REVISION,
  INVALID_ENROLLMENT,
  INVALID_RESERVATION,
  INVALID_SAVED_TIME,
  INVALID_SUGGESTED_TIME,
  REOPEN_EDITOR,
  RESERVE_DOES_NOT_EDIT,
} from "./messages.ts";
import { ROLE_INVALID } from "../../../shared/domain/messages.ts";

const rejects = (message: string) => (error: unknown) =>
  error instanceof AppError && error.status === 400 && error.message === message;

test("text accepts non-empty strings up to the limit and nothing else", () => {
  assert.equal(isText("a"), true);
  assert.equal(isText("x".repeat(100)), true);
  assert.equal(isText("x".repeat(101)), false);
  assert.equal(isText("x".repeat(101), 200), true);
  for (const value of ["", 1, null, undefined, ["a"], {}]) assert.equal(isText(value), false);
});

test("roles are exactly tank, healer and dps by strict equality", () => {
  for (const role of ["tank", "healer", "dps"]) assert.equal(isRole(role), true);
  for (const role of ["Tank", "healer ", "", null, undefined, ["tank"]]) assert.equal(isRole(role), false);
});

test("times are zero-padded 24h HH:MM, with the old coercion of non-strings", () => {
  for (const time of ["00:00", "09:30", "21:00", "23:59"]) assert.equal(isTime(time), true, time);
  for (const time of ["24:00", "9:30", "12:60", "12:5", " 12:00", "12:00 ", "", "ab:cd"])
    assert.equal(isTime(time), false, time);
  assert.equal(isTime(["21:00"]), true);
  assert.equal(isTime(2100), false);
});

test("the command path list is the old whitelist", () => {
  assert.deepEqual(
    [...COMMAND_PATHS],
    [
      "/propose",
      "/reserve",
      "/leave",
      "/cancel",
      "/change-dungeon",
      "/edit-proposal",
      "/enrollment",
      "/suggested-time",
      "/completion",
      "/admin/correct",
    ],
  );
  assert.equal(isCommandPath("/reserve"), true);
  for (const path of ["/maintenance", "/agenda", "/reserve/", "/nope", ""]) assert.equal(isCommandPath(path), false);
});

test("path predicates select the same routes as the old checks", () => {
  assert.deepEqual(COMMAND_PATHS.filter(requiresVerifiedCharacter), ["/propose", "/change-dungeon", "/edit-proposal"]);
  assert.deepEqual(COMMAND_PATHS.filter(requiresDungeon), [
    "/propose",
    "/change-dungeon",
    "/edit-proposal",
    "/completion",
  ]);
  assert.deepEqual(
    COMMAND_PATHS.filter((path) => !requiresFiveSeatDungeon(path)),
    ["/completion"],
  );
  assert.deepEqual(
    COMMAND_PATHS.filter((path) => !requiresSlot(path)),
    ["/completion"],
  );
});

test("edit-proposal preflight checks revision, expected time, then suggested time", () => {
  for (const revision of [undefined, 0, -1, 1.5, "1", null])
    assert.throws(() => assertPreflight("/edit-proposal", { revision }), rejects(INVALID_EDIT_REVISION));
  assert.throws(
    () => assertPreflight("/edit-proposal", { revision: 1, expected_time: "25:00", suggested_time: "bad" }),
    rejects(INVALID_SAVED_TIME),
  );
  assert.throws(
    () => assertPreflight("/edit-proposal", { revision: 1, expected_time: null, suggested_time: "bad" }),
    rejects(INVALID_SUGGESTED_TIME),
  );
  assert.doesNotThrow(() =>
    assertPreflight("/edit-proposal", { revision: 1, expected_time: null, suggested_time: null }),
  );
  assert.doesNotThrow(() => assertPreflight("/edit-proposal", { revision: 3, expected_time: "21:00" }));
});

test("reserve may not carry dungeon or time fields, even when null", () => {
  assert.throws(() => assertPreflight("/reserve", { dungeon_id: "d" }), rejects(RESERVE_DOES_NOT_EDIT));
  assert.throws(() => assertPreflight("/reserve", { suggested_time: null }), rejects(RESERVE_DOES_NOT_EDIT));
  assert.doesNotThrow(() => assertPreflight("/reserve", { character_id: "a", role: "tank", revision: 1 }));
  assert.doesNotThrow(() => assertPreflight("/propose", { dungeon_id: "d", suggested_time: "bad" }));
});

test("a reservation needs a character, a role and an integer revision", () => {
  assert.doesNotThrow(() => assertReservation({ character_id: "a", role: "dps", revision: 0 }));
  for (const body of [
    { role: "dps", revision: 1 },
    { character_id: "a", role: "mage", revision: 1 },
    { character_id: "a", role: "dps", revision: "1" },
    { character_id: "a", role: "dps", revision: 1.5 },
    { character_id: "", role: "dps", revision: 1 },
  ])
    assert.throws(() => assertReservation(body), rejects(INVALID_RESERVATION));
});

test("flag and time rules reject the same values as the old route", () => {
  assert.throws(() => assertRole({ role: "bard" }), rejects(ROLE_INVALID));
  assert.doesNotThrow(() => assertRole({ role: "healer" }));
  for (const completed of [true, false, null]) assert.doesNotThrow(() => assertCompletionFlag({ completed }));
  for (const body of [{}, { completed: "yes" }, { completed: 1 }])
    assert.throws(() => assertCompletionFlag(body), rejects(INVALID_COMPLETION));
  for (const closed of [true, false]) assert.doesNotThrow(() => assertEnrollmentFlag({ closed }));
  for (const body of [{}, { closed: 1 }, { closed: null }])
    assert.throws(() => assertEnrollmentFlag(body), rejects(INVALID_ENROLLMENT));
  for (const body of [{}, { suggested_time: null }, { suggested_time: "21:30" }])
    assert.doesNotThrow(() => assertSuggestedTime(body));
  assert.throws(() => assertSuggestedTime({ suggested_time: "21:60" }), rejects(INVALID_SUGGESTED_TIME));
  assert.throws(() => assertEditorTimeSupplied({ suggested_time: "21:00" }), rejects(REOPEN_EDITOR));
  assert.doesNotThrow(() => assertEditorTimeSupplied({ expected_time: undefined }));
  assert.throws(() => assertHistoricTimeUnchanged({ suggested_time: "21:00" }), rejects(HISTORIC_TIME_FIXED));
  assert.doesNotThrow(() => assertHistoricTimeUnchanged({ suggested_time: null }));
});

test("a day proposal slot is the first 32 hex digits of the digest in UUID shape", () => {
  const digest = "96d5929fcf01dc76fb27467137f354aa" + "0".repeat(32);
  assert.equal(derivedSlot(digest), "96d5929f-cf01-dc76-fb27-467137f354aa");
});
