import assert from "node:assert/strict";
import { test } from "node:test";
import { createNodeSqliteDatabase } from "../../platform/node/sqlite-database.ts";
import { loadCommandGolden } from "../../testing/golden/golden.ts";
import type { GoldenCommand } from "../../testing/golden/golden-types.ts";
import type { StatementCollector } from "../application/atomic-command.ts";
import type { SqlDatabase, SqlStatement, SqlValue } from "../application/sql.ts";
import { AppError } from "../domain/app-error.ts";
import { MISSING_REQUEST_ID, REQUEST_ID_REUSED } from "../domain/messages.ts";
import { createAtomicCommand } from "./atomic-command.ts";
import { canonicalJson, sha256Hex } from "./web-crypto.ts";

const golden = loadCommandGolden();

const ONCE = "NOT EXISTS (SELECT 1 FROM commands WHERE participant_id=? AND request_id=?)";
const GUARD_PREFIX = "INSERT INTO _checks(ok) SELECT CASE WHEN (";
const GUARD_SUFFIX = ") THEN 1 ELSE 0 END WHERE " + ONCE;

interface Recorded {
  sql: string;
  values: SqlValue[];
}

function recordingDb(batches: Recorded[][], existing: { body_hash: string } | null = null): SqlDatabase {
  const statement = (sql: string, values: SqlValue[]): SqlStatement & Recorded => ({
    sql,
    values,
    bind: (...args) => statement(sql, args),
    first: async <Row>() => existing as Row | null,
    all: async () => ({ results: [], meta: { changes: 0 } }),
    run: async () => ({ results: [], meta: { changes: 0 } }),
  });
  return {
    prepare: (sql) => statement(sql, []),
    batch: async (statements) => {
      batches.push((statements as (SqlStatement & Recorded)[]).map(({ sql, values }) => ({ sql, values })));
      return [];
    },
  };
}

function replayModuleStatements(command: GoldenCommand) {
  return (tx: StatementCollector) => {
    for (const { sql, values } of command.statements.slice(1, -2)) {
      assert.deepEqual(values.slice(-2), [command.actorId, command.requestBody.request_id]);
      const own = values.slice(0, -2);
      if (sql.startsWith(GUARD_PREFIX) && sql.endsWith(GUARD_SUFFIX))
        tx.guard(sql.slice(GUARD_PREFIX.length, -GUARD_SUFFIX.length), own);
      else tx.mutate(sql.replaceAll(ONCE, "$ONCE"), own);
    }
  };
}

test("golden data covers every command the booking pipeline issues", () => {
  assert.deepEqual([...new Set(golden.commands.map((command) => command.path))].sort(), [
    "/admin/correct",
    "/cancel",
    "/change-dungeon",
    "/completion",
    "/edit-proposal",
    "/enrollment",
    "/leave",
    "/propose",
    "/reserve",
    "/suggested-time",
  ]);
  assert.ok(golden.commands.length >= 34);
});

test("golden data records both Telegram outbox and vacancy states", () => {
  const values = (state: string, pattern: RegExp) =>
    golden.commands
      .filter((command) => command.telegram === state)
      .flatMap((command) => command.statements)
      .filter((statement) => pattern.test(statement.sql))
      .flatMap((statement) => statement.values);
  for (const [state, expected] of [
    ["disabled", "disabled"],
    ["pending", "pending"],
  ] as const) {
    assert.ok(values(state, /INTO telegram_outbox/).includes(expected), `outbox ${state}`);
    assert.ok(values(state, /INTO telegram_vacancies/).includes(expected), `vacancy ${state}`);
  }
  assert.equal(new Set(golden.commands.map((command) => command.name)).size, golden.commands.length);
});

test("body hash equals the hash recorded from the old worker for every recorded command", async () => {
  for (const command of golden.commands)
    assert.equal(await sha256Hex(canonicalJson([command.path, command.resolvedBody])), command.bodyHash, command.name);
});

test("canonical JSON sorts keys with localeCompare at every depth and keeps array order", () => {
  assert.equal(
    canonicalJson({ b: 1, a: { d: 2, c: [{ z: 1, y: 2 }, 3] } }),
    '{"a":{"c":[{"y":2,"z":1},3],"d":2},"b":1}',
  );
  assert.equal(canonicalJson(["/x", { b: 1, B: 2, a: 3 }]), JSON.stringify(["/x", { a: 3, b: 1, B: 2 }]));
});

test("statement framing equals the old applyCommand output for every recorded command", async () => {
  for (const command of golden.commands) {
    const batches: Recorded[][] = [];
    const result = await createAtomicCommand(recordingDb(batches)).commit({
      actorId: command.actorId,
      path: command.path,
      body: command.resolvedBody,
      now: new Date(command.now),
      build: replayModuleStatements(command),
    });
    assert.deepEqual(result, { kind: "committed" }, command.name);
    assert.equal(batches.length, 1, command.name);
    assert.deepEqual(batches[0], command.statements, command.name);
  }
});

test("framing order: hash guard first, commands insert and DELETE FROM _checks last", () => {
  for (const command of golden.commands) {
    const { statements } = command;
    assert.match(
      statements[0]!.sql,
      /^INSERT INTO _checks\(ok\) SELECT CASE WHEN NOT EXISTS \(SELECT 1 FROM commands/,
      command.name,
    );
    assert.deepEqual(statements[0]!.values, [command.actorId, command.requestBody.request_id, command.bodyHash]);
    assert.match(
      statements.at(-2)!.sql,
      /^INSERT INTO commands\(participant_id,request_id,body_hash,created_at\)/,
      command.name,
    );
    assert.deepEqual(statements.at(-2)!.values, [
      command.actorId,
      command.requestBody.request_id,
      command.bodyHash,
      command.now,
      command.actorId,
      command.requestBody.request_id,
    ]);
    assert.deepEqual(statements.at(-1), { sql: "DELETE FROM _checks", values: [] });
  }
});

test("$ONCE expansion appends the actor and request id after the statement's own binds", async () => {
  const batches: Recorded[][] = [];
  await createAtomicCommand(recordingDb(batches)).commit({
    actorId: "u",
    path: "/x",
    body: { request_id: "request-0001" },
    now: new Date("2026-01-01T00:00:00Z"),
    build(tx) {
      tx.mutate("UPDATE t SET a=? WHERE b=? AND $ONCE", [1, "b"]);
      tx.guard("EXISTS (SELECT 1 WHERE ?=?)", [1, 1]);
    },
  });
  const [, mutate, guard] = batches[0]!;
  assert.equal(mutate!.sql, `UPDATE t SET a=? WHERE b=? AND ${ONCE}`);
  assert.deepEqual(mutate!.values, [1, "b", "u", "request-0001"]);
  assert.equal(guard!.sql, `${GUARD_PREFIX}EXISTS (SELECT 1 WHERE ?=?)${GUARD_SUFFIX}`);
  assert.deepEqual(guard!.values, [1, 1, "u", "request-0001"]);
});

test("request ids must match the old pattern", async () => {
  for (const request_id of [undefined, "", "short", "x".repeat(101), "bad id with spaces", 12345678, null]) {
    await assert.rejects(
      createAtomicCommand(recordingDb([])).commit({
        actorId: "u",
        path: "/x",
        body: { request_id },
        now: new Date(),
        build() {},
      }),
      (error: unknown) => error instanceof AppError && error.status === 400 && error.message === MISSING_REQUEST_ID,
    );
  }
});

function seeded() {
  const db = createNodeSqliteDatabase(":memory:");
  db.raw.exec("INSERT INTO participants VALUES ('u','U','h','2026-01-01T00:00:00Z')");
  return db;
}

const audit = (tx: StatementCollector, id: string) =>
  tx.mutate("INSERT INTO audit SELECT ?,?,?,?,? WHERE $ONCE", [id, "u", "/x", "t", "2026-01-01T00:00:00Z"]);

const count = async (db: SqlDatabase, table: string) =>
  ((await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()) as { n: number }).n;

test("a committed command writes its statements and one commands row, and leaves _checks empty", async () => {
  const db = seeded();
  const command = createAtomicCommand(db);
  const result = await command.commit({
    actorId: "u",
    path: "/x",
    body: { request_id: "request-0001" },
    now: new Date("2026-01-01T00:00:00Z"),
    build: (tx) => audit(tx, "a1"),
  });
  assert.deepEqual(result, { kind: "committed" });
  assert.equal(await count(db, "audit"), 1);
  assert.equal(await count(db, "commands"), 1);
  assert.equal(await count(db, "_checks"), 0);
  db.close();
});

test("replaying the same request returns success without building or writing anything", async () => {
  const db = seeded();
  const command = createAtomicCommand(db);
  const spec = {
    actorId: "u",
    path: "/x",
    body: { request_id: "request-0001", n: 1 },
    now: new Date("2026-01-01T00:00:00Z"),
  };
  await command.commit({ ...spec, build: (tx) => audit(tx, "a1") });
  let built = false;
  const replay = await command.commit({
    ...spec,
    build() {
      built = true;
    },
  });
  assert.deepEqual(replay, { kind: "replayed" });
  assert.equal(built, false);
  assert.equal(await count(db, "audit"), 1);
  db.close();
});

test("the same request id with a different body or path is a 409", async () => {
  const db = seeded();
  const command = createAtomicCommand(db);
  const base = {
    actorId: "u",
    now: new Date("2026-01-01T00:00:00Z"),
    build: (tx: StatementCollector) => audit(tx, "a1"),
  };
  await command.commit({ ...base, path: "/x", body: { request_id: "request-0001", n: 1 } });
  for (const [path, body] of [
    ["/x", { request_id: "request-0001", n: 2 }],
    ["/y", { request_id: "request-0001", n: 1 }],
  ] as const)
    await assert.rejects(
      command.commit({ ...base, path, body }),
      (error: unknown) => error instanceof AppError && error.status === 409 && error.message === REQUEST_ID_REUSED,
    );
  db.close();
});

test("a failed guard returns conflict and rolls back every statement", async () => {
  const db = seeded();
  const result = await createAtomicCommand(db).commit({
    actorId: "u",
    path: "/x",
    body: { request_id: "request-0001" },
    now: new Date("2026-01-01T00:00:00Z"),
    build(tx) {
      audit(tx, "a1");
      tx.guard("EXISTS (SELECT 1 FROM groups)");
      audit(tx, "a2");
    },
  });
  assert.deepEqual(result, { kind: "conflict" });
  assert.equal(await count(db, "audit"), 0);
  assert.equal(await count(db, "commands"), 0);
  assert.equal(await count(db, "_checks"), 0);
  db.close();
});

function bothReadBeforeEitherWrites(inner: SqlDatabase): SqlDatabase {
  let arrivals = 0;
  let release: () => void = () => {};
  const barrier = new Promise<void>((resolve) => (release = resolve));
  const gated = (statement: SqlStatement): SqlStatement => ({
    bind: (...values) => gated(statement.bind(...values)),
    first: async <Row>() => {
      const row = await statement.first<Row>();
      if (++arrivals === 2) release();
      await barrier;
      return row;
    },
    all: () => statement.all(),
    run: () => statement.run(),
  });
  return {
    prepare: (sql) =>
      sql.startsWith("SELECT body_hash FROM commands") ? gated(inner.prepare(sql)) : inner.prepare(sql),
    batch: (statements) => inner.batch(statements),
  };
}

test("a concurrent duplicate cannot write twice: $ONCE suppresses the loser", async () => {
  const db = seeded();
  const command = createAtomicCommand(bothReadBeforeEitherWrites(db));
  const spec = {
    actorId: "u",
    path: "/x",
    body: { request_id: "request-0001" },
    now: new Date("2026-01-01T00:00:00Z"),
  };
  const outcomes = await Promise.all([
    command.commit({ ...spec, build: (tx) => audit(tx, "a1") }),
    command.commit({ ...spec, build: (tx) => audit(tx, "a2") }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.kind === "committed").length, 2);
  assert.equal(await count(db, "audit"), 1);
  assert.equal(await count(db, "commands"), 1);
  db.close();
});

test("a concurrent request id reused with another body loses at the hash guard", async () => {
  const db = seeded();
  const command = createAtomicCommand(bothReadBeforeEitherWrites(db));
  const base = { actorId: "u", path: "/x", now: new Date("2026-01-01T00:00:00Z") };
  const outcomes = await Promise.all([
    command.commit({ ...base, body: { request_id: "request-0001", n: 1 }, build: (tx) => audit(tx, "a1") }),
    command.commit({ ...base, body: { request_id: "request-0001", n: 2 }, build: (tx) => audit(tx, "a2") }),
  ]);
  assert.deepEqual(outcomes.map((outcome) => outcome.kind).sort(), ["committed", "conflict"]);
  assert.equal(await count(db, "audit"), 1);
  db.close();
});
