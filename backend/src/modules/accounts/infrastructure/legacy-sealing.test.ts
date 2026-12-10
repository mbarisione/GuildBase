import assert from "node:assert/strict";
import { test } from "node:test";
import Legacy from "../../../../account.mjs";
import { createTokenSealer } from "./token-sealer.ts";

const BNET_TOKEN_KEY = "ab".repeat(32);
const sealer = createTokenSealer({ BNET_TOKEN_KEY });
const legacyEnv = { BNET_TOKEN_KEY };

test("tokens sealed by account.mjs open here and the other way round", async () => {
  const fromLegacy = await Legacy.sealed(legacyEnv, "acct", "refresh", "legacy-token");
  assert.equal(await sealer.open("acct", "refresh", fromLegacy), "legacy-token");
  const fromNew = await sealer.seal("acct", "refresh", "new-token");
  assert.equal(await Legacy.sealed(legacyEnv, "acct", "refresh", fromNew, true), "new-token");
});
