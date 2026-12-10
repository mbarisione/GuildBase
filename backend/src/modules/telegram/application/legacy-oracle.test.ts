import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { appearsInOld, loadOracle, type TelegramOracle } from "../../../testing/golden/oracles.ts";
import * as messages from "../domain/messages.ts";
import { announcement } from "./announcement.ts";
import { proposalStatus } from "./proposal-status.ts";

const old = loadOracle<TelegramOracle>("telegram");
const NOW = new Date("2026-12-01T10:00:00Z");

test("announcements match the old formatter for every proposal shape", () => {
  assert.ok(old.announcements.length >= 10);
  for (const { name, proposal, now, plain, linked } of old.announcements) {
    assert.deepEqual(announcement(proposal, old.roster, old.catalog, undefined, new Date(now)), plain, name);
    assert.deepEqual(
      announcement(proposal, old.roster, old.catalog, "https://example.test/app/", new Date(now)),
      linked,
      name,
    );
  }
});

test("status matches the old classification at every boundary", () => {
  assert.ok(old.statuses.length >= 20);
  for (const { name, proposal, at, status } of old.statuses)
    assert.equal(proposalStatus(proposal, new Date(at)), status, `${name} at ${at}`);
  assert.equal(proposalStatus(null, NOW), "expired");
});

const source = (file: string) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const current = source("../domain/messages.ts") + source("./announcement.ts");

test("every user-facing string of the old source still appears in the new source", () => {
  assert.ok(old.userFacing.length >= 15);
  for (const text of old.userFacing) assert.ok(current.includes(text), "new: " + text);
});

test("every string constant of the new messages appears in the old source", () => {
  const strings = Object.values(messages).filter((value) => typeof value === "string") as string[];
  assert.ok(strings.length >= 13);
  for (const value of strings) assert.ok(appearsInOld("telegram", value), value);
});
