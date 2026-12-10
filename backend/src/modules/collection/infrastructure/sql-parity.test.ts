import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOracle, type SqlOracle } from "../../../testing/golden/oracles.ts";
import { describeReport, sqlParity } from "../../../testing/golden/sql-parity.ts";
import * as messages from "../domain/messages.ts";
import * as snapshot from "../domain/snapshot.ts";

const old = loadOracle<SqlOracle>("sql").files.collection;

// The repository imports these constants where old collection.mjs inlined their text: the comparison substitutes
// the real values, so a changed message or key prefix shows up as a changed statement.
const externals = { ...messages, ...snapshot };
const owners = [{ file: new URL("./collection-repository.ts", import.meta.url), externals }];

const report = sqlParity(old, owners);

test("every statement the old collection module sends is still sent by the repository, byte for byte", () => {
  assert.ok(old.length >= 15, `found ${old.length}`);
  assert.deepEqual(report.oldNotCarried, [], describeReport(report));
});

test("every statement the collection repository sends comes from the old collection module", () => {
  assert.ok(report.owned >= 15, `found ${report.owned}`);
  assert.deepEqual(report.newNotOld, [], describeReport(report));
});

test("the collection allowlists are empty and stay that way", () => {
  assert.deepEqual(report.staleRules, [], describeReport(report));
});
