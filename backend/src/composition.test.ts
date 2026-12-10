import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestDeps } from "./testing/fakes.ts";

const PUBLIC_MEMBERS = {
  accounts: ["assertOwned", "authorize", "cleanup", "csrf", "me", "owned", "refreshOwnership", "route", "session"],
  auction: ["cleanup", "route"],
  booking: ["route"],
  collection: ["cleanup", "publishedVersion", "route", "snapshotResponse"],
  maintenance: ["cleanup"],
  publication: ["gameResponse", "roster", "route", "validateDungeon"],
  telegram: ["cleanup", "configured", "drain", "enqueue", "enqueueWithdrawal", "readProposal", "status"],
};

test("composition exposes one api per module with the frozen public members", () => {
  const { deps } = createTestDeps();
  assert.deepEqual(Object.keys(deps.apis).sort(), Object.keys(PUBLIC_MEMBERS));
  for (const [name, api] of Object.entries(deps.apis))
    assert.deepEqual(Object.keys(api).sort(), PUBLIC_MEMBERS[name as keyof typeof PUBLIC_MEMBERS], name);
});
