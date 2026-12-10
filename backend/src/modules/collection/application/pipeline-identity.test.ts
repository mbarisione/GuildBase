import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonWebKeyData, JwksSource } from "../../../shared/application/jwks.ts";
import { parseConfig } from "../../../shared/config.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { verifyRs256 } from "../infrastructure/rs256.ts";
import { pipelineIdentity } from "./pipeline-identity.ts";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const config = parseConfig({ APP_URL: "https://fixture/app/", COLLECTION_ENABLED: "true" });

async function keyPair(kid = "fixture") {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid } as JsonWebKeyData;
  return { jwk, privateKey: pair.privateKey };
}

const signer = await keyPair();
const stranger = await keyPair();

function claimsFor(patch: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: "https://token.actions.githubusercontent.com",
    aud: "https://fixture/collection",
    repository: "mbarisione/GuildBase",
    repository_id: "1477827028",
    repository_owner_id: "161491242",
    ref: "refs/heads/main",
    workflow_ref: "mbarisione/GuildBase/.github/workflows/update.yml@refs/heads/main",
    event_name: "workflow_dispatch",
    run_id: "4242",
    iat: now,
    nbf: now - 5,
    exp: now + 300,
    ...patch,
  };
}

async function signed(
  patch: Record<string, unknown> = {},
  options: { kid?: string; alg?: string; key?: Awaited<ReturnType<typeof keyPair>>["privateKey"] } = {},
) {
  const prefix = `${encode({ alg: options.alg ?? "RS256", kid: options.kid ?? "fixture" })}.${encode(claimsFor(patch))}`;
  const signature = Buffer.from(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", options.key ?? signer.privateKey, new TextEncoder().encode(prefix)),
  ).toString("base64url");
  return `${prefix}.${signature}`;
}

const requestWith = (authorization?: string) =>
  new Request("https://fixture/collection/pipeline/claim", {
    method: "POST",
    headers: authorization ? { Authorization: authorization } : {},
  });

function source(keys: readonly JsonWebKeyData[]) {
  const calls: (string | undefined)[] = [];
  const jwks: JwksSource = {
    keys: async (kid) => {
      calls.push(kid);
      return keys;
    },
  };
  return { jwks, calls };
}

const deps = (jwks: JwksSource) => ({ config, jwks, verifyRs256 });
const phase = (name: string) => (error: unknown) =>
  error instanceof AppError &&
  error.status === 401 &&
  error.message === `Identità della raccolta non verificata (${name}).`;

test("a correctly signed token yields its run id as a string", async () => {
  const { jwks, calls } = source([signer.jwk]);
  assert.equal(await pipelineIdentity(deps(jwks), requestWith(`Bearer ${await signed()}`)), "4242");
  assert.deepEqual(calls, ["fixture"]);
});

test("missing, malformed and oversized tokens fail in the token phase without touching the JWKS", async () => {
  const { jwks, calls } = source([signer.jwk]);
  const good = await signed();
  const cases = [
    undefined,
    "Basic abc",
    "Bearer a.b",
    "Bearer a.b.c.d",
    "Bearer !!.@@.##",
    `Bearer ${"a".repeat(12001)}`,
    "Bearer e30.e30",
  ];
  for (const authorization of cases)
    await assert.rejects(
      pipelineIdentity(deps(jwks), requestWith(authorization)),
      phase("token"),
      String(authorization),
    );
  await assert.rejects(
    pipelineIdentity(deps(jwks), requestWith(`Bearer ${good.split(".").slice(0, 2).join(".")}`)),
    phase("token"),
  );
  assert.deepEqual(calls, []);
});

test("expired, wrong issuer, wrong audience, wrong repository and wrong algorithm fail in the claims phase", async () => {
  const { jwks, calls } = source([signer.jwk]);
  const now = Math.floor(Date.now() / 1000);
  const patches: Record<string, unknown>[] = [
    { exp: now - 1, iat: now - 100 },
    { iss: "https://evil.example" },
    { aud: "https://other/collection" },
    { repository: "other/repo" },
    { ref: "refs/heads/other" },
    { iat: now + 120, exp: now + 300 },
  ];
  for (const patch of patches)
    await assert.rejects(pipelineIdentity(deps(jwks), requestWith(`Bearer ${await signed(patch)}`)), phase("claims"));
  await assert.rejects(
    pipelineIdentity(deps(jwks), requestWith(`Bearer ${await signed({}, { alg: "HS256" })}`)),
    phase("claims"),
  );
  assert.deepEqual(calls, []);
});

test("a missing APP_URL cannot derive the audience and fails in the claims phase", async () => {
  const { jwks } = source([signer.jwk]);
  const noUrl = { ...deps(jwks), config: parseConfig({}) };
  await assert.rejects(pipelineIdentity(noUrl, requestWith(`Bearer ${await signed()}`)), phase("claims"));
});

test("an unknown kid, a non-RSA key and a failing JWKS fail in the keys phase", async () => {
  const token = `Bearer ${await signed()}`;
  await assert.rejects(
    pipelineIdentity(deps(source([stranger.jwk]).jwks), requestWith(`Bearer ${await signed({}, { kid: "other" })}`)),
    phase("keys"),
  );
  await assert.rejects(
    pipelineIdentity(deps(source([{ ...signer.jwk, kty: "EC" }]).jwks), requestWith(token)),
    phase("keys"),
  );
  await assert.rejects(pipelineIdentity(deps(source([]).jwks), requestWith(token)), phase("keys"));
  const offline: JwksSource = {
    keys: async () => {
      throw new Error("jwks offline");
    },
  };
  await assert.rejects(pipelineIdentity(deps(offline), requestWith(token)), phase("keys"));
});

test("a signature from another key or a tampered payload fails in the signature phase", async () => {
  const { jwks } = source([signer.jwk]);
  const forged = await signed({}, { key: stranger.privateKey });
  await assert.rejects(pipelineIdentity(deps(jwks), requestWith(`Bearer ${forged}`)), phase("signature"));
  const [header, , signature] = (await signed()).split(".");
  const tampered = `${header}.${encode(claimsFor({ run_id: "1" }))}.${signature}`;
  await assert.rejects(pipelineIdentity(deps(jwks), requestWith(`Bearer ${tampered}`)), phase("signature"));
  const emptySignature = (await signed()).split(".").slice(0, 2).join(".") + ".";
  await assert.rejects(pipelineIdentity(deps(jwks), requestWith(`Bearer ${emptySignature}`)), phase("signature"));
});

test("a test JWKS source is consulted on every call, so keys can change between requests", async () => {
  let current: readonly JsonWebKeyData[] = [];
  const calls: string[] = [];
  const jwks: JwksSource = {
    keys: async () => {
      calls.push("keys");
      return current;
    },
  };
  const token = `Bearer ${await signed()}`;
  await assert.rejects(pipelineIdentity(deps(jwks), requestWith(token)), phase("keys"));
  current = [signer.jwk];
  assert.equal(await pipelineIdentity(deps(jwks), requestWith(token)), "4242");
  assert.equal(calls.length, 2);
});
