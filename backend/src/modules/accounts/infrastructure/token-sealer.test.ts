import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import type { DeterministicSeal, MalformedKey, SealerRejection } from "../../../testing/golden/oracles.ts";
import { createTokenSealer } from "./token-sealer.ts";

interface Vector {
  key: string;
  accountId: string;
  kind: "access" | "refresh";
  plaintext: string;
  sealed: string;
}

const { vectors, rejections, malformedKeys, deterministic } = JSON.parse(
  fs.readFileSync(new URL("./token-sealer.vectors.json", import.meta.url), "utf8"),
) as {
  vectors: Vector[];
  rejections: SealerRejection[];
  malformedKeys: MalformedKey[];
  deterministic: DeterministicSeal[];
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

test("ciphertexts the original implementation rejects are rejected with the same error", async () => {
  assert.ok(rejections.length >= 30);
  assert.deepEqual(new Set(rejections.map((entry) => entry.why)).size, 10);
  for (const { key, accountId, kind, value, why, errorName } of rejections)
    await assert.rejects(
      () => createTokenSealer({ BNET_TOKEN_KEY: key }).open(accountId, kind, value),
      (error: Error) => error.name === errorName,
      `${accountId}: ${why}`,
    );
});

test("a malformed key fails sealing and opening exactly as the original implementation did", async () => {
  const first = vectors[0] as Vector;
  assert.ok(malformedKeys.length >= 12);
  for (const { key, operation, outcome } of malformedKeys) {
    const sealer = createTokenSealer({ BNET_TOKEN_KEY: key ?? undefined });
    const run =
      operation === "seal"
        ? () => sealer.seal("acct", "access", "x")
        : () => sealer.open(first.accountId, first.kind, first.sealed);
    const actual = await run().then(
      () => "ok",
      (error: Error) => error.name,
    );
    assert.equal(actual, outcome, `${String(key)} ${operation}`);
  }
});

test("with the same key, IV, account, kind and plaintext the sealer writes the exact bytes the old sealed() wrote", async () => {
  assert.ok(deterministic.length >= 6);
  assert.ok(new Set(deterministic.map((entry) => entry.iv)).size >= 5);
  assert.ok(
    deterministic.some((entry) => entry.plaintext === "") &&
      deterministic.some((entry) => entry.plaintext.length > 200),
  );
  for (const { key, iv, accountId, kind, plaintext, sealed } of deterministic) {
    const draws: number[] = [];
    const sealer = createTokenSealer({ BNET_TOKEN_KEY: key }, (bytes) => {
      draws.push(bytes.length);
      bytes.set(Uint8Array.from(iv.match(/../g) as RegExpMatchArray, (byte) => parseInt(byte, 16)));
      return bytes;
    });
    assert.equal(await sealer.seal(accountId, kind, plaintext), sealed, `${accountId} ${kind} ${iv}`);
    assert.deepEqual(draws, [12], "exactly one 12-byte IV is drawn per seal");
    assert.equal(await sealer.open(accountId, kind, sealed), plaintext);
  }
});

test("by default the IV comes from crypto.getRandomValues at the moment of sealing", async () => {
  const original = crypto.getRandomValues;
  let calls = 0;
  Object.defineProperty(crypto, "getRandomValues", {
    configurable: true,
    writable: true,
    value: (bytes: Uint8Array) => {
      calls++;
      return original.call(crypto, bytes);
    },
  });
  try {
    await createTokenSealer({ BNET_TOKEN_KEY }).seal("acct", "access", "x");
  } finally {
    Object.defineProperty(crypto, "getRandomValues", { configurable: true, writable: true, value: original });
  }
  assert.equal(calls, 1);
});
