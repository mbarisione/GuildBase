import assert from "node:assert/strict";
import { test } from "node:test";
import type { SqlDatabase } from "../../shared/application/sql.ts";
import { D1_MAX_BOUND_PARAMETERS, D1_MAX_STATEMENT_BYTES, createNodeSqliteDatabase } from "./sqlite-database.ts";

function memory(): ReturnType<typeof createNodeSqliteDatabase> {
  const db = createNodeSqliteDatabase(":memory:", { migrations: false });
  db.raw.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, qty INTEGER)");
  return db;
}

test("first() resolves null when there are no rows", async () => {
  const db = memory();
  assert.equal(await db.prepare("SELECT * FROM t WHERE id=?").bind(1).first(), null);
  db.close();
});

test("run() reports meta.changes and all() returns rows", async () => {
  const db = memory();
  assert.equal((await db.prepare("INSERT INTO t(name) VALUES (?),(?)").bind("a", "b").run()).meta.changes, 2);
  assert.equal((await db.prepare("UPDATE t SET qty=1 WHERE name='a'").run()).meta.changes, 1);
  const { results } = await db.prepare("SELECT name FROM t ORDER BY name").all<{ name: string }>();
  assert.deepEqual(
    results.map((row) => row.name),
    ["a", "b"],
  );
  db.close();
});

test("RETURNING works for first(), run() and inside batch()", async () => {
  const db = memory();
  const first = await db
    .prepare("INSERT INTO t(name) VALUES (?) RETURNING id,name")
    .bind("a")
    .first<{ name: string }>();
  assert.equal(first?.name, "a");
  const [inserted, updated] = await db.batch([
    db.prepare("INSERT INTO t(name) VALUES (?) RETURNING name").bind("b"),
    db.prepare("UPDATE t SET qty=7 RETURNING name"),
  ]);
  assert.deepEqual(
    inserted?.results.map((row) => (row as { name: string }).name),
    ["b"],
  );
  assert.equal(inserted?.meta.changes, 1);
  assert.equal(updated?.results.length, 2);
  assert.equal(updated?.meta.changes, 2);
  db.close();
});

test("raw constraint error messages pass through unchanged", async () => {
  const db = memory();
  await db.prepare("INSERT INTO t(name) VALUES ('a')").run();
  await assert.rejects(
    db.prepare("INSERT INTO t(name) VALUES ('a')").run(),
    /^Error: UNIQUE constraint failed: t\.name$/,
  );
  await assert.rejects(db.prepare("INSERT INTO t(name) VALUES (NULL)").run(), /NOT NULL constraint failed: t\.name/);
  db.close();
});

test("bound parameters are limited to 100 like D1", () => {
  const db = memory();
  const statement = db.prepare("SELECT 1");
  statement.bind(...Array.from({ length: D1_MAX_BOUND_PARAMETERS }, () => 1));
  assert.throws(
    () => statement.bind(...Array.from({ length: D1_MAX_BOUND_PARAMETERS + 1 }, () => 1)),
    /too many SQL variables/,
  );
  db.close();
});

test("statements are limited to 100 KB", () => {
  const db = memory();
  const padded = "SELECT '" + "x".repeat(D1_MAX_STATEMENT_BYTES) + "'";
  assert.throws(() => db.prepare(padded), /statement too long/);
  assert.doesNotThrow(() => db.prepare("SELECT '" + "x".repeat(D1_MAX_STATEMENT_BYTES - 20) + "'"));
  db.close();
});

test("transaction control statements are rejected, including behind comments and in lower case", () => {
  const db = memory();
  for (const sql of [
    "BEGIN",
    "begin immediate",
    "COMMIT",
    "ROLLBACK",
    "SAVEPOINT a",
    "RELEASE a",
    "END TRANSACTION",
    "-- note\nBEGIN",
    "/* note */ SAVEPOINT x",
  ])
    assert.throws(() => db.prepare(sql), /transaction control/, sql);
  assert.doesNotThrow(() => db.prepare("SELECT 'BEGIN'"));
  assert.doesNotThrow(() => db.prepare("UPDATE t SET name='END' WHERE id=1"));
  db.close();
});

test("binding undefined or objects throws and booleans become integers", async () => {
  const db = memory();
  const statement = db.prepare("SELECT ? AS v");
  assert.throws(() => statement.bind(undefined as never), /D1_TYPE_ERROR: Type 'undefined'/);
  assert.throws(() => statement.bind({} as never), /D1_TYPE_ERROR: Type 'object'/);
  assert.throws(() => statement.bind([1] as never), /D1_TYPE_ERROR: Type 'object'/);
  assert.deepEqual(await statement.bind(true as never).first(), { v: 1 });
  db.close();
});

test("batch is one transaction that rolls back every statement when one fails", async () => {
  const db = memory();
  await assert.rejects(
    db.batch([
      db.prepare("INSERT INTO t(name) VALUES ('a')"),
      db.prepare("INSERT INTO t(name) VALUES ('b')"),
      db.prepare("INSERT INTO t(name) VALUES ('a')"),
    ]),
    /UNIQUE constraint failed/,
  );
  assert.equal(((await db.prepare("SELECT COUNT(*) AS n FROM t").first()) as { n: number }).n, 0);
  const results = await db.batch([db.prepare("INSERT INTO t(name) VALUES ('a')"), db.prepare("DELETE FROM t")]);
  assert.deepEqual(
    results.map((r) => r.meta.changes),
    [1, 1],
  );
  db.close();
});

test("a failed batch leaves the database usable for the next transaction", async () => {
  const db = memory();
  await assert.rejects(db.batch([db.prepare("INSERT INTO nowhere VALUES (1)")]));
  await db.batch([db.prepare("INSERT INTO t(name) VALUES ('ok')")]);
  assert.equal(((await db.prepare("SELECT COUNT(*) AS n FROM t").first()) as { n: number }).n, 1);
  db.close();
});

test("batch rejects statements that came from another database", async () => {
  const db = memory();
  const foreign = { bind: () => foreign, first: async () => null, all: async () => ({}), run: async () => ({}) };
  await assert.rejects((db as SqlDatabase).batch([foreign as never]), /only statements prepared by this database/);
  db.close();
});

test("fixture clock overrides strftime('now') only for the supported formats", async () => {
  let at = 1_800_000_123_456;
  const db = createNodeSqliteDatabase(":memory:", { migrations: false, clock: () => at });
  assert.deepEqual(await db.prepare("SELECT strftime('%s','now') AS s, strftime('%f','now') AS f").first(), {
    s: "1800000123",
    f: "00.456",
  });
  at += 1000;
  assert.equal(((await db.prepare("SELECT strftime('%s','now') AS s").first()) as { s: string }).s, "1800000124");
  await assert.rejects(db.prepare("SELECT strftime('%Y','now')").first(), /Unsupported fixture clock format/);
  db.close();
});

test("foreign keys are enforced", async () => {
  const db = createNodeSqliteDatabase(":memory:", { migrations: false });
  db.raw.exec("CREATE TABLE p (id INTEGER PRIMARY KEY); CREATE TABLE c (p INTEGER REFERENCES p(id))");
  await assert.rejects(db.prepare("INSERT INTO c VALUES (9)").run(), /FOREIGN KEY constraint failed/);
  db.close();
});

test("a failure that SQLite already rolled back is reported as itself", async () => {
  const db = memory();
  await assert.rejects(
    db.batch([
      db.prepare("INSERT INTO t(name) VALUES ('a')"),
      db.prepare("INSERT OR ROLLBACK INTO t(name) VALUES ('a')"),
    ]),
    /UNIQUE constraint failed/,
  );
  assert.equal(db.raw.isTransaction, false);
  assert.equal(((await db.prepare("SELECT COUNT(*) AS n FROM t").first()) as { n: number }).n, 0);
  db.close();
});
