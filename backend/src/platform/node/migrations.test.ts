import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loadOracle, type MigrationsOracle } from "../../testing/golden/oracles.ts";
import { BINDING_MIGRATION_ERROR, DEFAULT_MIGRATIONS_DIR, applyMigrations, listMigrations } from "./migrations.ts";
import { createNodeSqliteDatabase } from "./sqlite-database.ts";

const oracle = loadOracle<MigrationsOracle>("migrations");

const schemaOf = (db: DatabaseSync): string[] =>
  (
    db
      .prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name<>'schema_migrations'")
      .all() as { type: string; name: string; sql: string | null }[]
  )
    .map((row) => `${row.type}:${row.name}:${row.sql}`)
    .sort();

const tempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "guildbase-migrations-"));

function copyMigrations(target: string, upTo?: string): void {
  for (const file of listMigrations()) {
    if (upTo && file.name > upTo) continue;
    fs.copyFileSync(file.path, path.join(target, file.name + ".sql"));
  }
}

test("migration order keeps the order the old local database applied them in", () => {
  assert.deepEqual(
    listMigrations().map((file) => file.name),
    oracle.order,
  );
  assert.equal(oracle.order.length, 12);
});

test("a fresh database gets the exact schema the old local database produced", () => {
  const fresh = createNodeSqliteDatabase(":memory:");
  const legacy = oracle.schema.map((row) => `${row.type}:${row.name}:${row.sql}`).sort();
  assert.deepEqual(schemaOf(fresh.raw), legacy);
  assert.ok(legacy.length > 30);
  fresh.close();
});

test("foreign keys are enforced exactly as the old local database enforced them", () => {
  assert.equal(oracle.foreignKeysPragma, "PRAGMA foreign_keys=ON");
  const fresh = createNodeSqliteDatabase(":memory:");
  const row = fresh.raw.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number };
  assert.equal(row.foreign_keys, oracle.foreignKeysEnabled);
  fresh.close();
});

test("applying in filename order gives the same schema as production D1 migrations", () => {
  const alphabetical = new DatabaseSync(":memory:");
  const files = fs.readdirSync(DEFAULT_MIGRATIONS_DIR).sort();
  for (const file of files) alphabetical.exec(fs.readFileSync(path.join(DEFAULT_MIGRATIONS_DIR, file), "utf8"));
  const tracked = createNodeSqliteDatabase(":memory:");
  assert.deepEqual(schemaOf(tracked.raw), schemaOf(alphabetical));
  tracked.close();
  alphabetical.close();
});

test("running twice applies nothing the second time", () => {
  const db = new DatabaseSync(":memory:");
  assert.equal(applyMigrations(db).length, 12);
  assert.deepEqual(applyMigrations(db), []);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get() as { n: number }).n, 12);
  db.close();
});

test("a database with the old local schema is adopted without re-running any migration", () => {
  const dir = tempDir();
  const file = path.join(dir, "shared.sqlite");
  const old = new DatabaseSync(file);
  old.exec(oracle.foreignKeysPragma);
  for (const row of oracle.schema) old.exec(row.sql);
  old.close();
  const db = new DatabaseSync(file);
  assert.deepEqual(applyMigrations(db), []);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get() as { n: number }).n, 12);
  db.close();
  fs.rmSync(dir, { recursive: true });
});

test("a partially migrated legacy database is adopted and only the missing migrations run", () => {
  const dir = tempDir();
  const file = path.join(dir, "shared.sqlite");
  const legacy = new DatabaseSync(file);
  for (const migration of listMigrations().slice(0, 5)) legacy.exec(fs.readFileSync(migration.path, "utf8"));
  legacy.exec("INSERT INTO participants VALUES ('p','P','h','2026-01-01T00:00:00Z')");
  legacy.close();
  const db = createNodeSqliteDatabase(file);
  assert.equal((db.raw.prepare("SELECT COUNT(*) AS n FROM participants").get() as { n: number }).n, 1);
  assert.equal((db.raw.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get() as { n: number }).n, 12);
  assert.ok(db.raw.prepare("SELECT 1 FROM sqlite_master WHERE name='collection_job'").get());
  db.close();
  fs.rmSync(dir, { recursive: true });
});

test("the binding migration error text equals what the old local database raised", () => {
  assert.ok(oracle.bindingError.message.startsWith("Telegram binding migration failed"));
  assert.equal(BINDING_MIGRATION_ERROR, oracle.bindingError.message);
});

test("a conflicting Telegram binding keeps the special error and applies nothing from that migration", () => {
  const dir = tempDir();
  copyMigrations(dir, "0005_telegram");
  const db = new DatabaseSync(":memory:");
  applyMigrations(db, { dir });
  db.exec(`INSERT INTO proposal_instances VALUES ('a','s1','2026-01-01T00:00:00Z','d','c',1,0,1,'t','t'),('b','s2','2026-01-01T00:00:00Z','d','c',1,0,1,'t','t');
    INSERT INTO telegram_outbox(proposal_id,state,message_id,chat_id,bot_id,updated_at) VALUES ('a','synced',5,'-1',9,'t'),('b','synced',5,'-1',9,'t')`);
  copyMigrations(dir);
  assert.throws(
    () => applyMigrations(db, { dir }),
    (error: Error) => error.message === BINDING_MIGRATION_ERROR && error.cause instanceof Error,
  );
  assert.equal(oracle.bindingError.causeIsError, true);
  assert.equal(oracle.bindingError.bindingTableCreated, false);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='telegram_message_binding'").get(), undefined);
  assert.equal(
    db.prepare("SELECT 1 FROM schema_migrations WHERE name='0006_telegram_message_bindings'").get(),
    undefined,
  );
  db.close();
  fs.rmSync(dir, { recursive: true });
});

test("a migration failure that SQLite already rolled back is reported as itself", () => {
  const dir = tempDir();
  fs.writeFileSync(
    path.join(dir, "0001_broken.sql"),
    "CREATE TABLE broken(id INTEGER PRIMARY KEY);\nINSERT INTO broken VALUES (1);\nINSERT OR ROLLBACK INTO broken VALUES (1);\n",
  );
  const db = new DatabaseSync(":memory:");
  assert.throws(() => applyMigrations(db, { dir }), /UNIQUE constraint failed: broken\.id/);
  assert.equal(db.isTransaction, false);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='broken'").get(), undefined);
  db.close();
  fs.rmSync(dir, { recursive: true });
});
