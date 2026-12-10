import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ASSETS_UNAVAILABLE, GAME_DATA_UNAVAILABLE, NOT_FOUND } from "./messages.ts";

const OLD = fs.readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../worker.mjs"),
  "utf8",
);

test("the plain-text publication responses are the ones worker.mjs sends", () => {
  for (const message of [NOT_FOUND, ASSETS_UNAVAILABLE, GAME_DATA_UNAVAILABLE])
    assert.ok(OLD.includes(`"${message}"`), message);
  assert.deepEqual(
    [NOT_FOUND, ASSETS_UNAVAILABLE, GAME_DATA_UNAVAILABLE],
    ["Not found", "Account app not configured", "Published game data unavailable"],
  );
});
