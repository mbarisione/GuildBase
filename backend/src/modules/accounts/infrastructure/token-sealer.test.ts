import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createTokenSealer } from "./token-sealer.ts";

interface Vector {
  key: string;
  accountId: string;
  kind: "access" | "refresh";
  plaintext: string;
  sealed: string;
}

const { vectors } = JSON.parse(fs.readFileSync(new URL("./token-sealer.vectors.json", import.meta.url), "utf8")) as {
  vectors: Vector[];
};

const BNET_TOKEN_KEY = "ab".repeat(32);
const sealer = createTokenSealer({ BNET_TOKEN_KEY });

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

test("the frozen vectors use only a recognisably fake key", () => {
  assert.ok(vectors.length >= 4);
  for (const vector of vectors) assert.equal(vector.key, "0123456789abcdef".repeat(4));
});

test("ciphertexts produced by the original implementation still open to their plaintext", async () => {
  for (const vector of vectors) {
    const open = createTokenSealer({ BNET_TOKEN_KEY: vector.key });
    assert.equal(await open.open(vector.accountId, vector.kind, vector.sealed), vector.plaintext, vector.accountId);
  }
});

test("frozen ciphertexts fail for another account, another kind, another key or any tampering", async () => {
  for (const vector of vectors) {
    const open = createTokenSealer({ BNET_TOKEN_KEY: vector.key });
    const other = vector.kind === "access" ? "refresh" : "access";
    const [iv, body] = vector.sealed.split(".") as [string, string];
    const flipped = body.startsWith("A") ? "B" + body.slice(1) : "A" + body.slice(1);
    await assert.rejects(() => open.open(vector.accountId + "x", vector.kind, vector.sealed), "account");
    await assert.rejects(() => open.open(vector.accountId, other, vector.sealed), "kind");
    await assert.rejects(() => open.open(vector.accountId, vector.kind, iv + "." + flipped), "body");
    await assert.rejects(() => open.open(vector.accountId, vector.kind, iv), "missing body");
    await assert.rejects(() => open.open(vector.accountId, vector.kind, ""), "empty");
    await assert.rejects(
      () => createTokenSealer({ BNET_TOKEN_KEY }).open(vector.accountId, vector.kind, vector.sealed),
      "key",
    );
  }
});

test("without a usable key sealing fails with a plain TypeError, never an HTTP status", async () => {
  for (const key of [undefined, "", "a"]) {
    await assert.rejects(
      () => createTokenSealer({ BNET_TOKEN_KEY: key }).seal("acct", "access", "x"),
      (error: unknown) => error instanceof TypeError && !("status" in error),
      String(key),
    );
  }
  for (const key of ["abc"])
    await assert.rejects(() => createTokenSealer({ BNET_TOKEN_KEY: key }).seal("acct", "access", "x"), key);
});
