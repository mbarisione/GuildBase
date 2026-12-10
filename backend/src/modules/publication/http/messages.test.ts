import assert from "node:assert/strict";
import { test } from "node:test";
import { oldStrings } from "../../../testing/golden/oracles.ts";
import { ASSETS_UNAVAILABLE, GAME_DATA_UNAVAILABLE, NOT_FOUND } from "./messages.ts";

test("the plain-text publication responses are the ones the old worker sent", () => {
  const literals = new Set(oldStrings("worker"));
  for (const message of [NOT_FOUND, ASSETS_UNAVAILABLE, GAME_DATA_UNAVAILABLE])
    assert.ok(literals.has(message), message);
  assert.deepEqual(
    [NOT_FOUND, ASSETS_UNAVAILABLE, GAME_DATA_UNAVAILABLE],
    ["Not found", "Account app not configured", "Published game data unavailable"],
  );
});
