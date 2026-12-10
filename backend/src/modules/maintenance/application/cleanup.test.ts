import assert from "node:assert/strict";
import { test } from "node:test";
import { createNodeSqliteDatabase } from "../../../platform/node/sqlite-database.ts";
import { createMaintenanceRepository } from "../infrastructure/maintenance-repository.ts";
import { cleanup, type MaintenanceDeps } from "./cleanup.ts";

const NOW = new Date("2026-12-05T20:00:00.000Z");

function fakes(failAt?: string) {
  const calls: string[] = [];
  const step = (name: string) => async () => {
    calls.push(name);
    if (name === failAt) throw new Error(name);
  };
  const deps: MaintenanceDeps = {
    repository: {
      deleteExpired: async (cutoff) => {
        calls.push(`expired:${cutoff}`);
        if (failAt === "expired") throw new Error("expired");
      },
    },
    accounts: { cleanup: step("accounts") },
    collection: { cleanup: step("collection") },
    auction: { cleanup: step("auction") },
    telegram: { cleanup: step("telegram") },
  };
  return { deps, calls };
}

test("cleanup deletes thirty-day-old records first, then runs accounts, collection, auction and telegram in that order", async () => {
  const { deps, calls } = fakes();
  await cleanup(deps, NOW);
  assert.deepEqual(calls, ["expired:2026-11-05T20:00:00.000Z", "accounts", "collection", "auction", "telegram"]);
});

test("the first failure stops the sequence and propagates", async () => {
  for (const [failAt, ran] of [
    ["expired", 1],
    ["accounts", 2],
    ["collection", 3],
    ["auction", 4],
    ["telegram", 5],
  ] as const) {
    const { deps, calls } = fakes(failAt);
    await assert.rejects(cleanup(deps, NOW), { message: failAt });
    assert.equal(calls.length, ran, failAt);
  }
});

test("the repository removes only the shared tables' records older than the cutoff, in one batch", async () => {
  const db = createNodeSqliteDatabase(":memory:");
  db.raw.exec(`
    INSERT INTO participants VALUES ('p','P','h','2026-01-01T00:00:00Z');
    INSERT INTO participant_characters VALUES ('p','c');
    INSERT INTO groups VALUES ('old','2026-10-01T00:00:00Z','d','p',1,0,'t'), ('new','2026-12-06T00:00:00Z','d','p',1,0,'t');
    INSERT INTO completions VALUES ('p','c','d1','2026-10-01T00:00:00Z'), ('p','c','d2','2026-12-01T00:00:00Z');
    INSERT INTO commands VALUES ('p','r1','h','2026-10-01T00:00:00Z'), ('p','r2','h','2026-12-01T00:00:00Z');
    INSERT INTO audit VALUES ('a1','p','/x','t','2026-10-01T00:00:00Z'), ('a2','p','/x','t','2026-12-01T00:00:00Z');
  `);
  const batches: number[] = [];
  const counting = {
    ...db,
    prepare: db.prepare,
    batch: async (s: Parameters<typeof db.batch>[0]) => (batches.push(s.length), db.batch(s)),
  };
  await createMaintenanceRepository(counting as typeof db).deleteExpired("2026-11-05T20:00:00.000Z");
  const slots = db.raw
    .prepare("SELECT slot FROM groups")
    .all()
    .map((row) => row.slot);
  const count = (table: string) => (db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  assert.deepEqual(slots, ["new"]);
  assert.deepEqual([count("completions"), count("commands"), count("audit")], [1, 1, 1]);
  assert.deepEqual(batches, [4]);
});
