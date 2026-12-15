// Both source and generated Worker run these exact HTTP-level JWT fixtures.
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { localDB } from "../backend/local-db.mjs";
const worker = await import(process.env.GUILDBASE_WORKER_MODULE || "../backend/worker.mjs");
const NOW = Date.parse("2030-01-15T12:00:00Z"),
  seconds = NOW / 1000;
beforeEach(() => mock.method(Date, "now", () => NOW));
afterEach(() => mock.restoreAll());
const algorithm = {
  name: "RSASSA-PKCS1-v1_5",
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: "SHA-256",
};
const [pair, other, rsa512] = await Promise.all([
  crypto.subtle.generateKey(algorithm, true, ["sign", "verify"]),
  crypto.subtle.generateKey(algorithm, true, ["sign", "verify"]),
  crypto.subtle.generateKey({ ...algorithm, hash: "SHA-512" }, true, ["sign", "verify"]),
]);
const key = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "fixture" };
const key512 = { ...(await crypto.subtle.exportKey("jwk", rsa512.publicKey)), kid: "fixture512" };
const rotated = { ...(await crypto.subtle.exportKey("jwk", other.publicKey)), kid: "rotated" };
const claims = {
  iss: "https://token.actions.githubusercontent.com",
  aud: "https://isolated.invalid/collection",
  repository: "mbarisione/GuildBase",
  repository_id: "1477827028",
  repository_owner_id: "161491242",
  ref: "refs/heads/review-fixture",
  workflow_ref: "mbarisione/GuildBase/.github/workflows/update.yml@refs/heads/review-fixture",
  event_name: "workflow_dispatch",
  run_id: "123",
  iat: seconds,
  nbf: seconds - 5,
  exp: seconds + 300,
};
async function token(patch = {}, header = {}, signingKey = pair.privateKey) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signed = encode({ alg: "RS256", kid: "fixture", ...header }) + "." + encode({ ...claims, ...patch });
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signingKey, new TextEncoder().encode(signed));
  return signed + "." + Buffer.from(signature).toString("base64url");
}
function fixture(t, overrides = {}) {
  const DB = localDB();
  t.after(() => DB.close());
  return {
    DB,
    APP_URL: "https://isolated.invalid/app/",
    COLLECTION_ENABLED: "true",
    COLLECTION_REF: "review-fixture",
    GUILDBASE_ENV: "test",
    TEST_COLLECTION_KEYS: [key],
    ...overrides,
  };
}
function request(jwt, path = "claim", body = {}) {
  return new Request("https://isolated.invalid/collection/pipeline/" + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
async function rejected(env, jwt, path = "claim") {
  const r = await worker.handle(request(jwt, path), env);
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.equal(r.headers.get("Set-Cookie"), null);
  const body = await r.json();
  assert.match(body.error, /raccolta non verificata \((token|claims|keys|signature)\)/);
  assert.ok(!body.error.includes(jwt));
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM collection_job").first()).n, 0);
}
test("configured non-default branch and app audience accept manual/scheduled JWTs through claim and finish", async (t) => {
  for (const event of ["workflow_dispatch", "schedule"]) {
    const env = fixture(t),
      jwt = await token({ event_name: event });
    const r = await worker.handle(request(jwt), env);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.collect, true);
    assert.equal(body.job.run_id, "123");
    const finish = await worker.handle(
      request(jwt, "finish", { request_id: body.job.request_id, success: false }),
      env,
    );
    assert.equal(finish.status, 200);
    assert.equal((await finish.json()).job.state, "failed");
  }
});
test("wrong signature, algorithm, kid, embedded attacker key and critical headers reject at both callback routes", async (t) => {
  const cases = [
    ["wrong signature", {}, {}, other.privateKey],
    ["valid signature but disallowed RS512", {}, { alg: "RS512", kid: "fixture512" }, rsa512.privateKey, [key512]],
    ["unsecured algorithm", {}, { alg: "none" }],
    ["unknown key", {}, { kid: "unknown" }],
    ["missing key id", {}, { kid: undefined }],
    [
      "embedded key cannot override trusted keys",
      {},
      { jwk: rotated, jku: "https://attacker.invalid/keys" },
      other.privateKey,
    ],
    ["unsupported critical header", {}, { crit: ["unrecognized"], unrecognized: true }],
  ];
  for (const [name, patch, header, signer, keys] of cases)
    await t.test(name, async (sub) => {
      const jwt = await token(patch, header, signer);
      if (header.alg === "RS512") {
        const parts = jwt.split(".");
        assert.equal(
          await crypto.subtle.verify(
            "RSASSA-PKCS1-v1_5",
            rsa512.publicKey,
            Buffer.from(parts[2], "base64url"),
            new TextEncoder().encode(parts[0] + "." + parts[1]),
          ),
          true,
        );
      }
      for (const path of ["claim", "finish"])
        await rejected(fixture(sub, keys ? { TEST_COLLECTION_KEYS: keys } : {}), jwt, path);
    });
});
test("issuer, scalar audience, repository, branch, workflow, event and run claims remain pinned", async (t) => {
  const cases = [
    { iss: "https://attacker.invalid" },
    { aud: "https://wrong.invalid/collection" },
    { aud: [claims.aud] },
    { repository: "another/GuildBase" },
    { repository_id: "1" },
    { repository_owner_id: "1" },
    { ref: "refs/heads/main" },
    { workflow_ref: "mbarisione/GuildBase/.github/workflows/other.yml@refs/heads/review-fixture" },
    { event_name: "pull_request" },
    { run_id: "not-a-run" },
    { iat: undefined },
    { exp: undefined },
  ];
  for (const patch of cases)
    await t.test(
      Object.keys(patch)[0] + ":" + JSON.stringify(Object.values(patch)[0]),
      async (sub) => await rejected(fixture(sub), await token(patch)),
    );
});
test("strict expiration, skew and maximum lifetime survive JOSE's shared clock tolerance", async (t) => {
  for (const [name, patch] of [
    ["expired by one second", { iat: seconds - 100, exp: seconds - 1 }],
    ["expiration equals now", { iat: seconds - 100, exp: seconds }],
    ["future issued-at", { iat: seconds + 31 }],
    ["future not-before", { nbf: seconds + 31 }],
    ["lifetime over 600 seconds", { exp: seconds + 601 }],
  ])
    await t.test(name, async (sub) => await rejected(fixture(sub), await token(patch)));
  for (const patch of [
    { iat: seconds + 29, nbf: seconds + 29 },
    { nbf: undefined },
    { iat: seconds - 300, exp: seconds + 300 },
  ]) {
    const r = await worker.handle(request(await token(patch)), fixture(t));
    assert.equal(r.status, 200);
  }
});
test("confirmed old-verifier gaps reject nonnumeric dates and nonpositive token lifetimes", async (t) => {
  for (const patch of [
    { iat: String(seconds) },
    { exp: String(seconds + 300) },
    { nbf: "not-a-date" },
    { iat: seconds + 20, exp: seconds + 10 },
    { iat: seconds + 10, exp: seconds + 10 },
  ])
    await t.test(JSON.stringify(patch), async (sub) => await rejected(fixture(sub), await token(patch)));
});
test("JWKS are fetched only from the fixed issuer, cached, and refreshed for a rotated kid", async (t) => {
  let calls = 0;
  mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    assert.equal(url, "https://token.actions.githubusercontent.com/.well-known/jwks");
    assert.equal(options.cf.cacheTtl, 3600);
    assert.ok(options.signal);
    return Response.json({ keys: [calls === 1 ? key : rotated] });
  });
  const env = fixture(t);
  delete env.TEST_COLLECTION_KEYS;
  for (let i = 0; i < 2; i++) assert.equal((await worker.handle(request(await token()), env)).status, 200);
  assert.equal(calls, 1);
  assert.equal((await worker.handle(request(await token({}, { kid: "rotated" }, other.privateKey)), env)).status, 200);
  assert.equal(calls, 2);
});
test("JWKS outage returns only the existing safe 401 and never creates collection work", async (t) => {
  mock.method(globalThis, "fetch", async () => {
    throw Error("fixture upstream private detail");
  });
  const env = fixture(t);
  delete env.TEST_COLLECTION_KEYS;
  await rejected(env, await token({}, { kid: "uncached" }));
});
test(
  "actual generated Worker executes JOSE in a Web-API-only realm without Node globals or imports",
  { skip: !process.env.GUILDBASE_WORKER_MODULE },
  async (t) => {
    const bytes = await fs.readFile(new URL("../backend/dist/server/index.js", import.meta.url), "utf8");
    const context = vm.createContext({
      crypto,
      CryptoKey,
      structuredClone,
      Uint8Array,
      ArrayBuffer,
      Request,
      Response,
      Headers,
      URL,
      TextEncoder,
      TextDecoder,
      atob,
      btoa,
      AbortSignal,
      Date,
    });
    const module = new vm.SourceTextModule(bytes, { context });
    assert.deepEqual(module.dependencySpecifiers, []);
    await module.link(() => {
      throw Error("No external imports permitted");
    });
    await module.evaluate();
    assert.deepEqual(Object.keys(module.namespace).sort(), ["cleanup", "default", "handle"]);
    assert.equal(
      vm.runInContext("typeof process+','+typeof Buffer+','+typeof require", context),
      "undefined,undefined,undefined",
    );
    const env = fixture(t);
    context.binding = env.DB;
    context.keys = JSON.stringify([key]);
    const isolated = vm.runInContext(
      '({DB:binding,APP_URL:"https://isolated.invalid/app/",COLLECTION_ENABLED:"true",COLLECTION_REF:"review-fixture",GUILDBASE_ENV:"test",TEST_COLLECTION_KEYS:JSON.parse(keys)})',
      context,
    );
    const r = await module.namespace.default.fetch(request(await token()), isolated);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).job.run_id, "123");
    const bad = await module.namespace.default.fetch(request(await token({}, {}, other.privateKey)), isolated);
    assert.equal(bad.status, 401);
  },
);

test("typed shared callback boundary preserves runtime body validation and error contracts", async (t) => {
  const env = fixture(t),
    jwt = await token();
  const send = (body) =>
    worker.handle(
      new Request("https://isolated.invalid/collection/pipeline/finish", {
        method: "POST",
        headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
        body,
      }),
      env,
    );
  assert.equal((await send(JSON.stringify({ success: "true" }))).status, 400);
  assert.equal((await send("{")).status, 503);
  assert.equal((await send("null")).status, 503);
  const tooLarge = await send(" ".repeat(5500001));
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).error, "Snapshot fuori limite.");
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM collection_job").first()).n, 0);
});

test("signed active-run claims retain one batched expiry/read and no extra select", async (t) => {
  const env = fixture(t),
    jwt = await token();
  assert.equal((await worker.handle(request(jwt), env)).status, 200);
  const batch = env.DB.batch,
    prepare = env.DB.prepare;
  let batches = 0,
    reads = 0;
  env.DB.batch = async (statements) => {
    batches++;
    return batch(statements);
  };
  env.DB.prepare = (sql) => {
    const decorate = (stmt) => ({
      ...stmt,
      bind(...v) {
        return decorate(stmt.bind(...v));
      },
      async first() {
        reads++;
        return stmt.first();
      },
    });
    return decorate(prepare(sql));
  };
  const r = await worker.handle(request(jwt), env);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).collect, false);
  assert.equal(batches, 1);
  assert.equal(reads, 0);
});
