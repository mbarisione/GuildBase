import { webcrypto } from "node:crypto";
import type { SqlDatabase } from "../../../shared/application/sql.ts";
import { fixture, HOST, type Handle, type ScenarioSet } from "../query-scenarios.ts";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const USERS = { a: { characters: ["a"] }, b: { characters: ["b"] } };

interface Job {
  job: { request_id: string } | null;
}

async function signer() {
  const pair = await webcrypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = { ...(await webcrypto.subtle.exportKey("jwk", pair.publicKey)), kid: "fixture" };
  const token = async (claims: Record<string, unknown> = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const prefix = `${encode({ alg: "RS256", kid: "fixture" })}.${encode({
      iss: "https://token.actions.githubusercontent.com",
      aud: `${HOST}/collection`,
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
      ...claims,
    })}`;
    const signature = Buffer.from(
      await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(prefix)),
    ).toString("base64url");
    return { Authorization: `Bearer ${prefix}.${signature}` };
  };
  return { jwk, token };
}

const snapshots = (at: string) => {
  const site = JSON.stringify({
    members: [{ id: "one", level: 38 }],
    events: [],
    scan: { status: "partial" },
    generated_at: at,
    last_success_at: at,
  });
  return [
    { name: "site.json", body: site },
    { name: "dashboard.json", body: site },
  ];
};

const enabled = { COLLECTION_ENABLED: "true", GUILDBASE_ENV: "test", COLLECTION_REF: "main", APP_URL: `${HOST}/app/` };

async function collectionRoutes(handle: Handle) {
  const { jwk, token } = await signer();
  const { users, steps, call, close } = await fixture(handle, {
    users: USERS,
    env: {
      ...enabled,
      GITHUB_COLLECTION_TOKEN: "test-only-not-real",
      TEST_COLLECTION_FETCH: async () => new Response(null, { status: 204 }),
      TEST_COLLECTION_KEYS: [jwk],
    },
  });
  const signed = await token();
  await call("GET /collection/status signed out", "GET", "/collection/status");
  await call("POST /collection/refresh signed out", "POST", "/collection/refresh", { body: {} });
  await call("GET /collection/status empty", "GET", "/collection/status", { user: users.a });
  const refreshed = (await (
    await call("POST /collection/refresh", "POST", "/collection/refresh", { user: users.a, body: {} })
  ).json()) as Job;
  const first = refreshed.job?.request_id ?? "";
  await call("POST /collection/refresh joined", "POST", "/collection/refresh", { user: users.b, body: {} });
  await call("GET /collection/status", "GET", "/collection/status", { user: users.a });
  await call("GET /collection/status by request", "GET", `/collection/status?request_id=${first}`, { user: users.a });
  await call("GET /collection/status unknown request", "GET", `/collection/status?request_id=${crypto.randomUUID()}`, {
    user: users.a,
  });
  await call("GET /collection/status malformed request", "GET", "/collection/status?request_id=bad", { user: users.a });
  await call("PUT /collection/refresh", "PUT", "/collection/refresh", { user: users.a, body: {} });
  await call("GET /collection/nope", "GET", "/collection/nope", { user: users.a });
  await call("GET /collection/pipeline/claim", "GET", "/collection/pipeline/claim", { headers: signed });
  await call("POST /collection/pipeline/claim unsigned", "POST", "/collection/pipeline/claim", { body: {} });
  await call("POST /collection/pipeline/claim malformed token", "POST", "/collection/pipeline/claim", {
    headers: { Authorization: "Bearer abc.def.ghi" },
    body: {},
  });
  await call("POST /collection/pipeline/claim wrong audience", "POST", "/collection/pipeline/claim", {
    headers: await token({ aud: "https://other.invalid/collection" }),
    body: {},
  });
  await call("POST /collection/pipeline/finish before claim", "POST", "/collection/pipeline/finish", {
    headers: signed,
    body: { request_id: first, success: false },
  });
  await call("POST /collection/pipeline/claim invalid json", "POST", "/collection/pipeline/claim", {
    headers: signed,
    raw: "{",
  });
  await call("POST /collection/pipeline/claim oversized", "POST", "/collection/pipeline/claim", {
    headers: signed,
    raw: "x".repeat(5_500_001),
  });
  await call("POST /collection/pipeline/nope", "POST", "/collection/pipeline/nope", { headers: signed, body: {} });
  await call("POST /collection/pipeline/claim", "POST", "/collection/pipeline/claim", {
    headers: signed,
    body: { request_id: first },
  });
  await call("POST /collection/pipeline/claim running", "POST", "/collection/pipeline/claim", {
    headers: signed,
    body: { request_id: first },
  });
  const at = new Date().toISOString();
  const finish = { request_id: first, success: true, observed_at: at, snapshots: snapshots(at) };
  await call("POST /collection/pipeline/finish invalid outcome", "POST", "/collection/pipeline/finish", {
    headers: signed,
    body: { request_id: first },
  });
  await call("POST /collection/pipeline/finish", "POST", "/collection/pipeline/finish", {
    headers: signed,
    body: finish,
  });
  await call("POST /collection/pipeline/finish repeated", "POST", "/collection/pipeline/finish", {
    headers: signed,
    body: finish,
  });
  const next = (await (
    await call("POST /collection/refresh after success", "POST", "/collection/refresh", { user: users.a, body: {} })
  ).json()) as Job;
  await call("POST /collection/pipeline/claim scheduled", "POST", "/collection/pipeline/claim", {
    headers: signed,
    body: {},
  });
  await call("POST /collection/pipeline/finish failure", "POST", "/collection/pipeline/finish", {
    headers: signed,
    body: { request_id: next.job?.request_id, success: false },
  });
  await call("GET /collection/status after failure", "GET", "/collection/status", { user: users.b });
  close();
  return steps;
}

async function collectionDisabled(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle, { users: USERS });
  await call("GET /collection/status disabled", "GET", "/collection/status", { user: users.a });
  await call("POST /collection/refresh disabled", "POST", "/collection/refresh", { user: users.a, body: {} });
  await call("POST /collection/pipeline/claim disabled", "POST", "/collection/pipeline/claim", { body: {} });
  close();
  return steps;
}

async function collectionWithoutToken(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle, { users: USERS, env: enabled });
  await call("GET /collection/status", "GET", "/collection/status", { user: users.a });
  await call("POST /collection/refresh without token", "POST", "/collection/refresh", { user: users.a, body: {} });
  close();
  return steps;
}

async function collectionDispatchRejected(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle, {
    users: USERS,
    env: {
      ...enabled,
      GITHUB_COLLECTION_TOKEN: "test-only-not-real",
      TEST_COLLECTION_FETCH: async () => new Response("{}", { status: 429, headers: { "Retry-After": "120" } }),
    },
  });
  await call("POST /collection/refresh rate limited", "POST", "/collection/refresh", { user: users.a, body: {} });
  await call("POST /collection/refresh held back", "POST", "/collection/refresh", { user: users.a, body: {} });
  await call("GET /collection/status after rate limit", "GET", "/collection/status", { user: users.a });
  close();
  return steps;
}

const seedRunning = async (inner: SqlDatabase, requestId: string, requestedAt: string) => {
  await inner
    .prepare(
      "INSERT INTO collection_job(id,request_id,run_id,state,requested_at,lease_until,error,retry_at) VALUES (1,?,?,?,?,?,'',0)",
    )
    .bind(requestId, "9", "running", requestedAt, Date.now() + 1_000_000)
    .run();
};

async function collectionProbe(handle: Handle) {
  const requestId = "11111111-1111-1111-1111-111111111111";
  const { users, steps, call, close } = await fixture(handle, {
    users: USERS,
    env: async (inner) => {
      await seedRunning(inner, requestId, new Date(Date.now() - 300_000).toISOString());
      return {
        ...enabled,
        GITHUB_COLLECTION_TOKEN: "test-only-not-real",
        TEST_COLLECTION_FETCH: async () => Response.json({ id: 9, status: "completed" }),
      };
    },
  });
  await call("GET /collection/status probes the workflow", "GET", "/collection/status", { user: users.a });
  await call("GET /collection/status after probe", "GET", "/collection/status", { user: users.a });
  await call("GET /collection/status receipt", "GET", `/collection/status?request_id=${requestId}`, { user: users.a });
  close();
  return steps;
}

async function collectionProductionFinish(handle: Handle) {
  const requestId = "22222222-2222-2222-2222-222222222222";
  const observed = new Date().toISOString();
  const { jwk, token } = await signer();
  const { steps, call, close } = await fixture(handle, {
    users: USERS,
    env: async (inner) => {
      await seedRunning(inner, requestId, new Date(Date.now() - 5_000).toISOString());
      return {
        COLLECTION_ENABLED: "true",
        COLLECTION_REF: "main",
        APP_URL: `${HOST}/app/`,
        TEST_COLLECTION_KEYS: [jwk],
        TEST_COLLECTION_FETCH: async () => Response.json({ last_success_at: observed }),
      };
    },
  });
  const signed = await token({ run_id: "9" });
  await call("POST /collection/pipeline/finish unpublished", "POST", "/collection/pipeline/finish", {
    headers: signed,
    body: { request_id: requestId, success: true, observed_at: new Date(Date.now() + 60_000).toISOString() },
  });
  await call("POST /collection/pipeline/finish published", "POST", "/collection/pipeline/finish", {
    headers: signed,
    body: { request_id: requestId, success: true, observed_at: observed },
  });
  await call("POST /collection/pipeline/claim after publication", "POST", "/collection/pipeline/claim", {
    headers: signed,
    body: { created_at: "2000-01-01T00:00:00Z" },
  });
  close();
  return steps;
}

export const scenarios: ScenarioSet = {
  "collection-routes": collectionRoutes,
  "collection-disabled": collectionDisabled,
  "collection-without-token": collectionWithoutToken,
  "collection-dispatch-rejected": collectionDispatchRejected,
  "collection-probe": collectionProbe,
  "collection-production-finish": collectionProductionFinish,
};
