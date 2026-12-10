import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { sqlInventory } from "./sql-inventory.ts";

const SRC = fileURLToPath(new URL("../../", import.meta.url));

/** Files whose SQL is compared with an old module by a parity test (the test file that does it is named). */
const COMPARED: Record<string, string> = {
  "modules/accounts/infrastructure/accounts-repository.ts": "modules/accounts/legacy-oracle.test.ts",
  "modules/auction/infrastructure/auction-repository.ts": "modules/auction/infrastructure/sql-parity.test.ts",
  "modules/booking/infrastructure/booking-repository.ts": "modules/booking/infrastructure/sql-parity.test.ts",
  "modules/booking/infrastructure/booking-statements.ts": "modules/booking/infrastructure/sql-parity.test.ts",
  "modules/maintenance/infrastructure/maintenance-repository.ts": "modules/booking/infrastructure/sql-parity.test.ts",
  "shared/infrastructure/atomic-command.ts": "modules/booking/infrastructure/sql-parity.test.ts",
  "modules/collection/infrastructure/collection-repository.ts": "modules/collection/infrastructure/sql-parity.test.ts",
  "modules/telegram/infrastructure/repository.ts": "modules/telegram/infrastructure/sql-parity.test.ts",
  "platform/node/migrations.ts": "platform/node/sql-parity.test.ts",
  "platform/node/sqlite-database.ts": "platform/node/sql-parity.test.ts",
};

/** Files with SQL and no old counterpart. Adding a line here is a decision that needs a reason. */
const NEW_FEATURES: Record<string, string> = {
  "platform/node/server.ts":
    "the /health probe (`SELECT 1 AS ok`) of the new Node server; the old local-server.mjs had none",
};

const sources = (directory: string): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "testing" ? [] : sources(full);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [full] : [];
  });

test("every non-test file that sends SQL is compared with the old code or explicitly listed as new", () => {
  const withSql = sources(SRC)
    .filter((file) => sqlInventory(fs.readFileSync(file, "utf8"), "ts").length > 0)
    .map((file) => path.relative(SRC, file).split(path.sep).join("/"))
    .sort();
  assert.deepEqual(withSql, [...Object.keys(COMPARED), ...Object.keys(NEW_FEATURES)].sort());
  for (const test of new Set(Object.values(COMPARED))) assert.ok(fs.existsSync(path.join(SRC, test)), test);
  for (const reason of Object.values(NEW_FEATURES)) assert.ok(reason.trim());
});
