import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOracle, type SqlOracle } from "../../../testing/golden/oracles.ts";
import { describeReport, sqlParity } from "../../../testing/golden/sql-parity.ts";

const old = loadOracle<SqlOracle>("sql").files.telegram;
const owners = [{ file: new URL("./repository.ts", import.meta.url) }];

const report = sqlParity(old, owners, {
  renames: [
    {
      from: "${table}",
      to: "${queue}",
      why: "old telegram.mjs loops `for (const table of [...])`; the repository names the same table parameter `queue`",
    },
    {
      from: "${vacancy ?",
      to: '${queue === "telegram_vacancies" ?',
      why: 'old telegram.mjs hoists `const vacancy = queue === "telegram_vacancies"`; the repository inlines that condition',
    },
    {
      from: "${Number(p.revision)}",
      to: "${Number(revision)}",
      why: "old telegram.mjs reads the revision off the proposal `p`; claim() receives it as the `revision` parameter",
    },
  ],
});

test("every statement the old Telegram module sends is still sent by the repository, byte for byte", () => {
  assert.ok(old.length >= 20, `found ${old.length}`);
  assert.deepEqual(report.oldNotCarried, [], describeReport(report));
});

test("every statement the Telegram repository sends comes from the old Telegram module", () => {
  assert.ok(report.owned >= 20, `found ${report.owned}`);
  assert.deepEqual(report.newNotOld, [], describeReport(report));
});

test("the Telegram renames and allowlists are all still needed and justified", () => {
  assert.deepEqual(report.staleRules, [], describeReport(report));
});
