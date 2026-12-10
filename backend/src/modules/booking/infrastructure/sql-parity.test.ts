import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOracle, type SqlOracle } from "../../../testing/golden/oracles.ts";
import { describeReport, sqlParity } from "../../../testing/golden/sql-parity.ts";

// backend/worker.mjs held the booking commands, the read model, the retention purge and the idempotent command
// wrapper. They now live in three modules and one shared file.
const old = loadOracle<SqlOracle>("sql").files.worker;
const owners = [
  { file: new URL("./booking-repository.ts", import.meta.url) },
  { file: new URL("./booking-statements.ts", import.meta.url) },
  { file: new URL("../../maintenance/infrastructure/maintenance-repository.ts", import.meta.url) },
  { file: new URL("../../../shared/infrastructure/atomic-command.ts", import.meta.url) },
];

const report = sqlParity(old, owners, {
  oldOnly: [
    {
      sql: "SELECT character_id FROM participant_characters WHERE participant_id=?",
      why: "the old /me route for a participant without an account read its characters inline in worker.mjs; that read is now `participantCharacters` of the accounts repository (shared with the old account.mjs merge path, which sent the same statement)",
      carriedBy: { file: new URL("../../accounts/infrastructure/accounts-repository.ts", import.meta.url) },
    },
  ],
});

test("every statement the old worker sends is still sent by the module that now owns it, byte for byte", () => {
  assert.ok(old.length >= 40, `found ${old.length}`);
  assert.deepEqual(report.oldNotCarried, [], describeReport(report));
});

test("every statement of booking, maintenance and the atomic command wrapper comes from the old worker", () => {
  assert.ok(report.owned >= 35, `found ${report.owned}`);
  assert.deepEqual(report.newNotOld, [], describeReport(report));
});

test("the worker allowlists are all still needed and justified", () => {
  assert.deepEqual(report.staleRules, [], describeReport(report));
});

test("booking guard conditions are part of the inventory, not skipped", () => {
  assert.ok(old.filter((sql) => sql.startsWith("guard: ")).length >= 8);
  assert.ok(old.includes("guard: NOT EXISTS (SELECT 1 FROM groups WHERE slot=? AND cancelled=0)"));
});
