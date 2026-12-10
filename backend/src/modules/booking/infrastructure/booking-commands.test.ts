import assert from "node:assert/strict";
import { test } from "node:test";
import { createNodeSqliteDatabase } from "../../../platform/node/sqlite-database.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { createAtomicCommand } from "../../../shared/infrastructure/atomic-command.ts";
import { sha256Hex } from "../../../shared/infrastructure/web-crypto.ts";
import type { AccountActor } from "../../accounts/application/public.ts";
import { executeCommand } from "../application/execute-command.ts";
import type { BookingDeps } from "../application/ports.ts";
import { COMMAND_CONFLICT } from "../domain/messages.ts";
import { createBookingRepository } from "./booking-repository.ts";
import { createBookingStatements } from "./booking-statements.ts";

const NOW = new Date("2026-12-05T20:00:00.000Z");
const SLOT = "2026-12-06/21:00";
const PARTICIPANTS = ["p1", "p2", "p3", "p4", "p5", "p6"];

function setup() {
  const db = createNodeSqliteDatabase(":memory:", { clock: () => NOW.getTime() });
  for (const id of PARTICIPANTS) {
    db.raw.exec(`INSERT INTO participants VALUES ('${id}','${id}','hash-${id}','2026-12-01T00:00:00Z')`);
    db.raw.exec(`INSERT INTO participant_characters VALUES ('${id}','c-${id}')`);
  }
  const deps = {
    accounts: { refreshOwnership: async () => {}, owned: async () => ["c"], assertOwned: async () => {} },
    publication: {
      validateDungeon: async () => {},
      roster: async () => ({ members: PARTICIPANTS.map((id) => ({ id: `c-${id}` })) }),
    },
    telegram: {
      readProposal: async (id: string) => ({ slot: id, is_current: 1 }),
      enqueue: () => {},
      enqueueWithdrawal: () => {},
    },
    repository: createBookingRepository(db),
    statements: createBookingStatements(),
    command: createAtomicCommand(db),
    sha256Hex,
    newId: () => crypto.randomUUID(),
  } as unknown as BookingDeps;
  let sequence = 0;
  const run = async (participant: string, path: string, body: Record<string, unknown>, now = NOW) => {
    try {
      await executeCommand(
        deps,
        { id: participant, organizer: participant === "p1" } as AccountActor,
        path,
        { request_id: `request-${++sequence}`, ...body },
        now,
      );
      return "ok";
    } catch (error) {
      if (error instanceof AppError && error.status === 409 && error.message === COMMAND_CONFLICT) return "conflict";
      throw error;
    }
  };
  const reserve = (participant: string, role: string, revision = 1, character = `c-${participant}`) =>
    run(participant, "/reserve", { slot: SLOT, character_id: character, role, revision });
  const seats = () =>
    Object.fromEntries(
      db.raw
        .prepare("SELECT participant_id,seat FROM reservations WHERE slot=? ORDER BY seat")
        .all(SLOT)
        .map((row) => [row.participant_id, row.seat]),
    );
  const group = () => {
    const row = db.raw.prepare("SELECT revision,cancelled,dungeon_id FROM groups WHERE slot=?").get(SLOT);
    return row && { ...row };
  };
  const count = (table: string) => (db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { db, run, reserve, seats, group, count };
}

test("seats go to the lowest free seat of the chosen role and a full role is a conflict", async () => {
  const { run, reserve, seats } = setup();
  assert.equal(await run("p1", "/propose", { slot: SLOT, dungeon_id: "d", character_id: "c-p1", role: "tank" }), "ok");
  assert.equal(await reserve("p2", "healer"), "ok");
  for (const participant of ["p3", "p4", "p5"]) assert.equal(await reserve(participant, "dps"), "ok");
  assert.deepEqual(seats(), { p1: 0, p2: 1, p3: 2, p4: 3, p5: 4 });
  assert.equal(await reserve("p6", "dps"), "conflict");
  assert.equal(await reserve("p6", "tank"), "conflict");
  assert.deepEqual(seats(), { p1: 0, p2: 1, p3: 2, p4: 3, p5: 4 });
});

test("re-reserving keeps your own seat free for yourself and never steals another one", async () => {
  const { run, reserve, seats } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  await reserve("p2", "healer");
  await reserve("p3", "dps");
  await reserve("p4", "dps");
  assert.equal(await reserve("p3", "dps"), "ok");
  assert.deepEqual(seats(), { p2: 1, p3: 2, p4: 3 });
  assert.equal(await reserve("p3", "healer"), "conflict");
  assert.deepEqual(seats(), { p2: 1, p3: 2, p4: 3 });
  assert.equal(await reserve("p2", "tank"), "ok");
  assert.deepEqual(seats(), { p2: 0, p3: 2, p4: 3 });
});

test("the database refuses a reservation for a character the actor does not own, even when the application did not", async () => {
  const { run, reserve, seats, count } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  assert.equal(await reserve("p2", "dps", 1, "c-p3"), "conflict");
  assert.deepEqual(seats(), {});
  assert.equal(await run("p2", "/completion", { character_id: "c-p3", dungeon_id: "d", completed: true }), "conflict");
  assert.equal(count("completions"), 0);
  assert.equal(
    await run("p2", "/propose", { slot: "2026-12-06/23:00", dungeon_id: "d", character_id: "c-p3", role: "dps" }),
    "conflict",
  );
  assert.equal(count("groups"), 1);
  assert.equal(count("commands"), 1);
});

test("a failed command leaves neither a command record nor an audit row, so the request id stays usable", async () => {
  const { run, reserve, count } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  const commands = count("commands");
  const audits = count("audit");
  assert.equal(await reserve("p2", "dps", 99), "conflict");
  assert.equal(count("commands"), commands);
  assert.equal(count("audit"), audits);
  assert.equal(count("_checks"), 0);
});

test("reservations and organiser edits require the revision the client saw", async () => {
  const { run, reserve, group, seats } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  assert.equal(await run("p1", "/change-dungeon", { slot: SLOT, revision: 2, dungeon_id: "e" }), "conflict");
  assert.equal(await run("p1", "/change-dungeon", { slot: SLOT, revision: 1, dungeon_id: "e" }), "ok");
  assert.deepEqual(group(), { revision: 2, cancelled: 0, dungeon_id: "e" });
  assert.equal(await reserve("p2", "dps", 1), "conflict");
  assert.equal(await reserve("p2", "dps", 2), "ok");
  assert.deepEqual(seats(), { p2: 2 });
  assert.equal(await run("p1", "/change-dungeon", { slot: SLOT, revision: 3, dungeon_id: "d" }), "conflict");
});

test("only the creator changes or cancels a group, and cancelling removes every reservation", async () => {
  const { run, reserve, group, seats } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  await reserve("p2", "dps");
  assert.equal(await run("p2", "/cancel", { slot: SLOT, revision: 1 }), "conflict");
  assert.equal(await run("p2", "/edit-proposal", { slot: SLOT, revision: 1, dungeon_id: "e" }), "conflict");
  assert.deepEqual(group(), { revision: 1, cancelled: 0, dungeon_id: "d" });
  assert.equal(await run("p1", "/cancel", { slot: SLOT, revision: 1 }), "ok");
  assert.deepEqual(group(), { revision: 2, cancelled: 1, dungeon_id: "d" });
  assert.deepEqual(seats(), {});
  assert.equal(await reserve("p3", "dps", 2), "conflict");
});

test("an edit that keeps the dungeon does not bump the revision; one that changes it does", async () => {
  const { run, group } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  assert.equal(await run("p1", "/edit-proposal", { slot: SLOT, revision: 1, dungeon_id: "d" }), "ok");
  assert.equal(group()?.revision, 1);
  assert.equal(await run("p1", "/edit-proposal", { slot: SLOT, revision: 1, dungeon_id: "e" }), "ok");
  assert.equal(group()?.revision, 2);
});

test("a departure stops accepting reservations one hour after it starts", async () => {
  const { run, reserve, seats } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  const startsAt = Date.parse("2026-12-06T20:00:00.000Z");
  assert.equal(await run("p2", "/leave", { slot: SLOT }, new Date(startsAt + 3_599_000)), "ok");
  assert.equal(await run("p2", "/leave", { slot: SLOT }, new Date(startsAt + 3_601_000)), "conflict");
  assert.equal(await reserve("p2", "dps"), "ok");
  assert.deepEqual(seats(), { p2: 2 });
});

test("a day proposal can be closed by its creator only, and a closed one refuses reservations", async () => {
  const { run, db } = setup();
  assert.equal(await run("p1", "/propose", { date: "2026-12-05", dungeon_id: "d", suggested_time: "21:00" }), "ok");
  const { slot } = db.raw.prepare("SELECT slot FROM day_proposals").get() as { slot: string };
  const book = (participant: string) =>
    run(participant, "/reserve", { slot, character_id: `c-${participant}`, role: "dps", revision: 1 });
  assert.equal(await run("p2", "/enrollment", { slot, revision: 1, closed: true }), "conflict");
  assert.equal(await run("p1", "/enrollment", { slot, revision: 1, closed: true }), "ok");
  assert.equal(await book("p2"), "conflict");
  assert.equal(await run("p1", "/enrollment", { slot, revision: 1, closed: false }), "ok");
  assert.equal(await book("p2"), "ok");
});

test("editing a day proposal needs the time the editor saw", async () => {
  const { run, db } = setup();
  await run("p1", "/propose", { date: "2026-12-05", dungeon_id: "d", suggested_time: "21:00" });
  const { slot } = db.raw.prepare("SELECT slot FROM day_proposals").get() as { slot: string };
  const edit = (body: Record<string, unknown>) =>
    run("p1", "/edit-proposal", { slot, revision: 1, dungeon_id: "e", ...body });
  await assert.rejects(
    edit({ suggested_time: "22:00" }),
    (error: unknown) => error instanceof AppError && error.status === 400,
  );
  assert.equal(await edit({ suggested_time: "22:00", expected_time: "20:00" }), "conflict");
  assert.equal(await edit({ suggested_time: "22:00", expected_time: "21:00" }), "ok");
  const time = () => (db.raw.prepare("SELECT suggested_time AS t FROM day_proposals").get() as { t: string | null }).t;
  assert.equal(time(), "22:00");
  assert.equal(await run("p1", "/suggested-time", { slot, revision: 2, suggested_time: null }), "ok");
  assert.equal(time(), null);
});

test("completion records and clears the confirmation and the manual override independently", async () => {
  const { run, count } = setup();
  const complete = (completed: boolean | null) =>
    run("p2", "/completion", { character_id: "c-p2", dungeon_id: "d", completed });
  assert.equal(await complete(true), "ok");
  assert.deepEqual([count("completions"), count("completion_overrides")], [1, 0]);
  assert.equal(await complete(false), "ok");
  assert.deepEqual([count("completions"), count("completion_overrides")], [0, 1]);
  assert.equal(await complete(null), "ok");
  assert.deepEqual([count("completions"), count("completion_overrides")], [0, 0]);
});

test("an organizer correction removes the named participant's reservation only", async () => {
  const { run, reserve, seats } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  await reserve("p2", "dps");
  await reserve("p3", "dps");
  assert.equal(await run("p1", "/admin/correct", { slot: SLOT, participant_id: "p2" }), "ok");
  assert.deepEqual(seats(), { p3: 3 });
});

test("D1 rejects an undefined request value at bind time, before any batch runs", async () => {
  const { run, count } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  const bindError = { name: "TypeError", message: /D1_TYPE_ERROR/ };
  await assert.rejects(run("p1", "/enrollment", { slot: SLOT, closed: true }), bindError);
  await assert.rejects(run("p1", "/cancel", { slot: SLOT }), bindError);
  await assert.rejects(run("p2", "/completion", { dungeon_id: "d", completed: true }), bindError);
  assert.equal(count("commands"), 1);
  assert.equal(count("audit"), 1);
});

test("two users racing for the last seat of a role: exactly one wins and the other gets the conflict outcome", async () => {
  const { run, reserve, seats } = setup();
  await run("p1", "/propose", { slot: SLOT, dungeon_id: "d" });
  await reserve("p2", "healer");
  await reserve("p3", "dps");
  await reserve("p4", "dps");
  const outcomes = await Promise.all([reserve("p5", "dps"), reserve("p6", "dps")]);
  assert.deepEqual([...outcomes].sort(), ["conflict", "ok"]);
  assert.deepEqual(Object.values(seats()).sort(), [1, 2, 3, 4]);
});

test("racing proposals never push a departure day past three groups", async () => {
  const { run, count } = setup();
  const propose = (participant: string) => run(participant, "/propose", { date: "2026-12-06", dungeon_id: "d" });
  assert.equal(await propose("p1"), "ok");
  assert.equal(await propose("p2"), "ok");
  const outcomes = await Promise.all([propose("p3"), propose("p4")]);
  assert.deepEqual([...outcomes].sort(), ["conflict", "ok"]);
  assert.equal(count("groups"), 3);
  assert.equal(await propose("p5"), "conflict");
  assert.equal(count("groups"), 3);
});
