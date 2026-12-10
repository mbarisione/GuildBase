import assert from "node:assert/strict";
import { test } from "node:test";
import type { JwksSource } from "../../../shared/application/jwks.ts";
import { createTestDeps } from "../../../testing/fakes.ts";
import { createCollectionBridge } from "./legacy-bridge.ts";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function token(patch: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "https://fixture/collection",
    repository: "mbarisione/GuildBase",
    repository_id: "1477827028",
    repository_owner_id: "161491242",
    ref: "refs/heads/main",
    workflow_ref: "mbarisione/GuildBase/.github/workflows/update.yml@refs/heads/main",
    event_name: "workflow_dispatch",
    run_id: "123",
    iat: now,
    nbf: now - 5,
    exp: now + 300,
    ...patch,
  };
  return `${encode({ alg: "RS256", kid: "fixture" })}.${encode(claims)}.${Buffer.from("signature").toString("base64url")}`;
}

function pipeline(authorization?: string, path = "/collection/pipeline/claim") {
  return new Request("https://fixture" + path, {
    method: "POST",
    headers: authorization ? { Authorization: `Bearer ${authorization}` } : {},
    body: "{}",
  });
}

function bridge(jwks: JwksSource | undefined) {
  const { core } = createTestDeps({ bindings: { COLLECTION_ENABLED: "true", APP_URL: "https://fixture" }, jwks });
  return createCollectionBridge(core);
}

const failing = (calls: string[]): JwksSource => ({
  keys: async () => {
    calls.push("keys");
    throw new Error("jwks offline");
  },
});

const context = { now: new Date(), cors: {} };

async function reason(response: Response | null) {
  assert.equal(response?.status, 401);
  return ((await response?.json()) as { error: string }).error;
}

test("a JWKS failure surfaces in the keys phase, as in the old pipeline", async () => {
  const calls: string[] = [];
  const message = await reason(await bridge(failing(calls)).route(pipeline(token()), context));
  assert.match(message, /\(keys\)\.$/);
  assert.deepEqual(calls, ["keys"]);
});

test("earlier phases still fail first when the JWKS is down", async () => {
  const api = bridge(failing([]));
  assert.match(await reason(await api.route(pipeline(token({ aud: "other" })), context)), /\(claims\)\.$/);
  assert.match(await reason(await api.route(pipeline("not-a-token"), context)), /\(token\)\.$/);
});

test("signing keys are only requested for authenticated pipeline calls", async () => {
  const calls: string[] = [];
  const api = bridge(failing(calls));
  await api.route(pipeline(undefined), context);
  await api.route(pipeline(token(), "/collection/status"), context);
  await api.route(new Request("https://fixture/agenda", { headers: { Authorization: "Bearer x" } }), context);
  assert.deepEqual(calls, []);
});
