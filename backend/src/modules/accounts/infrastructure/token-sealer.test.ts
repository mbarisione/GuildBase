import assert from "node:assert/strict";
import { test } from "node:test";
import Legacy from "../../../../account.mjs";
import { createTokenSealer } from "./token-sealer.ts";

const BNET_TOKEN_KEY = "ab".repeat(32);
const sealer = createTokenSealer({ BNET_TOKEN_KEY });
const legacyEnv = { BNET_TOKEN_KEY };

test("a sealed token is two base64 parts, differs on every call and opens only for its account and kind", async () => {
  const first = await sealer.seal("acct", "access", "secret-token");
  const second = await sealer.seal("acct", "access", "secret-token");
  assert.match(first, /^[A-Za-z0-9+/=]{16}\.[A-Za-z0-9+/=]+$/);
  assert.notEqual(first, second);
  assert.ok(!first.includes("secret-token"));
  assert.equal(await sealer.open("acct", "access", first), "secret-token");
  await assert.rejects(() => sealer.open("other", "access", first));
  await assert.rejects(() => sealer.open("acct", "refresh", first));
  await assert.rejects(() => sealer.open("acct", "access", first.split(".")[0] as string));
});

test("tokens sealed by the previous implementation open here and the other way round", async () => {
  const fromLegacy = await Legacy.sealed(legacyEnv, "acct", "refresh", "legacy-token");
  assert.equal(await sealer.open("acct", "refresh", fromLegacy), "legacy-token");
  const fromNew = await sealer.seal("acct", "refresh", "new-token");
  assert.equal(await Legacy.sealed(legacyEnv, "acct", "refresh", fromNew, true), "new-token");
});

test("without a usable key sealing fails with a plain error, never an HTTP status", async () => {
  for (const key of [undefined, ""]) {
    const missing = createTokenSealer({ BNET_TOKEN_KEY: key });
    await assert.rejects(
      () => missing.seal("acct", "access", "x"),
      (error: unknown) => error instanceof TypeError && !("status" in error),
    );
  }
  await assert.rejects(() => createTokenSealer({ BNET_TOKEN_KEY: "abc" }).seal("acct", "access", "x"));
});
