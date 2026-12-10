import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { loadOracle, type MigrationsOracle, type SqlOracle } from "../../testing/golden/oracles.ts";
import { stringTable } from "../../testing/golden/sql-inventory.ts";
import { describeReport, sqlParity } from "../../testing/golden/sql-parity.ts";

// backend/local-db.mjs was the Node adapter and the migration runner in one file.
const sql = loadOracle<SqlOracle>("sql");
const old = sql.files.localDb;
const owners = [
  { file: new URL("./migrations.ts", import.meta.url) },
  { file: new URL("./sqlite-database.ts", import.meta.url) },
];

const NEW_TRACKING =
  "migration tracking (`schema_migrations`) is new in the TypeScript runner; the old localDB() probed sqlite_master on every start and recorded nothing";

const report = sqlParity(old, owners, {
  renames: [
    {
      from: /name='[a-z_]+'/g,
      to: "name=?",
      why: "old localDB() inlined one probe per migration; the runner binds the marker of each LEGACY_ORDER row (the markers themselves are compared in the next test)",
    },
  ],
  newOnly: [
    {
      sql: "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
      why: NEW_TRACKING,
    },
    { sql: "SELECT COUNT(*) AS n FROM schema_migrations", why: NEW_TRACKING },
    { sql: "SELECT name FROM schema_migrations", why: NEW_TRACKING },
    { sql: "INSERT INTO schema_migrations(name,applied_at) VALUES (?,?)", why: NEW_TRACKING },
    {
      sql: "INSERT OR IGNORE INTO schema_migrations(name,applied_at) VALUES (?,?)",
      why: "adopting a database the old localDB() created: its migrations are recorded as applied instead of being re-run",
    },
    {
      sql: "SELECT changes() AS n",
      why: "the D1 adapter reports meta.changes for writes that return rows (RETURNING); the old adapter's all() reported no meta at all",
    },
  ],
});

test("every statement of the old local database is still sent by the platform, byte for byte", () => {
  assert.ok(old.length >= 10, `found ${old.length}`);
  assert.deepEqual(report.oldNotCarried, [], describeReport(report));
});

test("every statement the platform sends comes from the old local database or is listed with a reason", () => {
  assert.ok(report.owned >= 10, `found ${report.owned}`);
  assert.deepEqual(report.newNotOld, [], describeReport(report));
});

test("the local database allowlists are all still needed and justified", () => {
  assert.deepEqual(report.staleRules, [], describeReport(report));
});

test("the migration probes bind exactly the tables the old local database probed, in its order", () => {
  const code = fs.readFileSync(new URL("./migrations.ts", import.meta.url), "utf8");
  const table = stringTable(code, "LEGACY_ORDER");
  assert.deepEqual(
    table.map(([, marker]) => marker),
    sql.localDbMarkers,
  );
  assert.deepEqual(
    table.map(([name]) => name),
    loadOracle<MigrationsOracle>("migrations").order,
  );
  assert.equal(table.length, 12);
});
