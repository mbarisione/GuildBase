import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOracle, type StringsOracle } from "../../testing/golden/oracles.ts";
import * as messages from "./messages.ts";

const inventory = new Set(Object.values(loadOracle<StringsOracle>("strings").files).flat());

test("every shared message is a string the old backend already sent", () => {
  const shared = Object.values(messages);
  assert.ok(shared.length >= 10);
  assert.ok(inventory.size > 500);
  assert.deepEqual(
    shared.filter((message) => !inventory.has(message)),
    [],
  );
});

test("no two shared constants hold the same text", () => {
  const shared = Object.values(messages);
  assert.equal(new Set(shared).size, shared.length);
});
