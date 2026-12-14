import { test } from "node:test";
import assert from "node:assert/strict";
import Collection from "../backend/collection.mjs";
import { localDB } from "../backend/local-db.mjs";
const worker = await import(process.env.GUILDBASE_WORKER_MODULE || "../backend/worker.mjs");
const pair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const key = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "publication-fixture" };
const digest = async (value) =>
  '"' + Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).toString("hex") + '"';
async function finish(e, body) {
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
    run_id: "1",
    iat: now,
    exp: now + 300,
  };
  const data =
    Buffer.from(JSON.stringify({ alg: "RS256", kid: key.kid })).toString("base64url") +
    "." +
    Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(data));
  return worker.handle(
    new Request("https://fixture/collection/pipeline/finish", {
      method: "POST",
      headers: { Authorization: "Bearer " + data + "." + Buffer.from(signature).toString("base64url") },
      body: JSON.stringify(body),
    }),
    e,
  );
}
async function fixture(t, options) {
  const DB = localDB(":memory:", options);
  t.after(() => DB.close());
  const e = {
    DB,
    APP_URL: "https://fixture/app/",
    GUILDBASE_ENV: "test",
    COLLECTION_ENABLED: "true",
    TEST_COLLECTION_KEYS: [key],
  };
  const { job } = await Collection.claim(e, "1", null);
  const at = new Date().toISOString();
  const site = JSON.stringify({ members: [{ id: "fixture", level: 38 }], last_success_at: at, scan: { status: "ok" } });
  const body = {
    request_id: job.request_id,
    success: true,
    observed_at: at,
    snapshots: [
      { name: "site.json", body: site },
      { name: "dashboard.json", body: site },
    ],
  };
  return { e, body };
}
async function store(DB, text) {
  await DB.batch([
    DB.prepare("INSERT OR REPLACE INTO collector_metadata VALUES(?,?)").bind("collection-snapshot:site.json", text),
    DB.prepare("INSERT OR REPLACE INTO collector_metadata VALUES(?,?)").bind(
      "collection-snapshot:etag:site.json",
      await digest(text),
    ),
  ]);
}
const rows = async (DB) =>
  (await DB.prepare("SELECT * FROM collector_metadata WHERE key LIKE 'collection-snapshot:%' ORDER BY key").all())
    .results;

test("single-read 304 and concurrent body/ETag publication remain consistent", async (t) => {
  const { e } = await fixture(t);
  await store(e.DB, '{"version":"old"}');
  const original = e.DB.prepare;
  let reads = 0,
    replace = false;
  e.DB.prepare = (sql) => {
    const decorate = (stmt) => ({
      ...stmt,
      bind(...v) {
        return decorate(stmt.bind(...v));
      },
      async first() {
        reads++;
        const row = await stmt.first();
        if (replace && !sql.includes("LEFT JOIN")) {
          replace = false;
          await store({ ...e.DB, prepare: original }, '{"version":"new"}');
        }
        return row;
      },
    });
    return decorate(original(sql));
  };
  const tag = await digest('{"version":"old"}');
  const cached = await worker.handle(
    new Request("https://fixture/app/data/site.json", { headers: { "If-None-Match": tag } }),
    e,
  );
  assert.equal(cached.status, 304);
  assert.equal(reads, 1);
  assert.equal(await cached.text(), "");
  reads = 0;
  replace = true;
  const fresh = await worker.handle(
    new Request("https://fixture/app/data/site.json", { headers: { "If-None-Match": '"other"' } }),
    e,
  );
  assert.equal(fresh.status, 200);
  assert.equal(await fresh.text(), '{"version":"new"}');
  assert.equal(fresh.headers.get("ETag"), await digest('{"version":"new"}'));
  assert.equal(reads, 2);
});
test("legacy snapshot without stored ETag hashes the actual body", async (t) => {
  const { e } = await fixture(t);
  await e.DB.prepare("INSERT INTO collector_metadata VALUES(?,?)")
    .bind("collection-snapshot:site.json", '{"legacy":true}')
    .run();
  const r = await worker.handle(new Request("https://fixture/app/data/site.json"), e);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("ETag"), await digest(await r.text()));
});
test("lease expiry between snapshot writes and acknowledgement rolls back the entire publication", async (t) => {
  let now = Date.now(),
    armed = false,
    calls = 0;
  const { e, body } = await fixture(t, {
    clock: () => {
      if (armed && ++calls === 5) now += 2100001;
      return now;
    },
  });
  await store(e.DB, '{"previous":"complete"}');
  const before = await rows(e.DB),
    batch = e.DB.batch;
  e.DB.batch = async (statements) => {
    armed = true;
    try {
      return await batch(statements);
    } finally {
      armed = false;
    }
  };
  const r = await finish(e, body);
  assert.equal(r.status, 409);
  assert.ok(calls >= 5);
  assert.deepEqual(await rows(e.DB), before);
  assert.equal((await e.DB.prepare("SELECT state FROM collection_job").first()).state, "running");
});
test("ownership loss at publication boundary preserves all previous snapshots", async (t) => {
  const { e, body } = await fixture(t);
  await store(e.DB, '{"previous":"complete"}');
  const before = await rows(e.DB),
    batch = e.DB.batch;
  let once = true;
  e.DB.batch = async (statements) => {
    if (once) {
      once = false;
      await e.DB.prepare("UPDATE collection_job SET run_id='new-run'").run();
    }
    return batch(statements);
  };
  assert.equal((await finish(e, body)).status, 409);
  assert.deepEqual(await rows(e.DB), before);
});
test("successful duplicate and concurrent finish acknowledgements are idempotent", async (t) => {
  const { e, body } = await fixture(t);
  const result = await Promise.all([finish(e, body), finish(e, body)]);
  assert.deepEqual(
    result.map((r) => r.status),
    [200, 200],
  );
  const before = await rows(e.DB);
  assert.equal((await finish(e, body)).status, 200);
  assert.deepEqual(await rows(e.DB), before);
  assert.equal((await Collection.status(e)).job.state, "succeeded");
});

test("production verification distinguishes stale Pages, fetch failure and invalid response", async (t) => {
  for (const [name, upstream, code] of [
    ["stale", async () => Response.json({ last_success_at: "2020-01-01T00:00:00Z" }), "pages_stale"],
    [
      "fetch",
      async () => {
        throw Error("private upstream details");
      },
      "pages_fetch_failed",
    ],
    ["invalid", async () => new Response("not JSON"), "pages_invalid"],
    ["permanent", async () => new Response(null, { status: 404 }), "pages_unavailable"],
  ])
    await t.test(name, async (sub) => {
      const { e, body } = await fixture(sub);
      e.GUILDBASE_ENV = "production";
      e.TEST_COLLECTION_FETCH = upstream;
      const before = await rows(e.DB),
        r = await finish(e, body);
      assert.equal(r.status, 503);
      const payload = await r.json();
      assert.equal(payload.code, code);
      assert.ok(!JSON.stringify(payload).includes("private upstream"));
      assert.deepEqual(await rows(e.DB), before);
      assert.equal((await Collection.status(e)).job.state, "running");
    });
});
test("production older observation followed by visibility succeeds without replacing snapshots or recollecting", async (t) => {
  const { e, body } = await fixture(t);
  e.GUILDBASE_ENV = "production";
  let calls = 0;
  e.TEST_COLLECTION_FETCH = async () =>
    Response.json({ last_success_at: ++calls === 1 ? "2020-01-01T00:00:00Z" : body.observed_at });
  assert.equal((await finish(e, body)).status, 503);
  const r = await finish(e, body);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).job.observed_at, body.observed_at);
  assert.equal(calls, 2);
  assert.deepEqual(await rows(e.DB), []);
});
test("internal persistence failure is safe and not classified as delayed Pages", async (t) => {
  const { e, body } = await fixture(t);
  const before = await rows(e.DB);
  e.DB.batch = async () => {
    throw Error("private binding failure");
  };
  const r = await finish(e, body);
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, "persistence_failed");
  assert.deepEqual(await rows(e.DB), before);
});
test("a newer Pages observation and expired ownership stop confirmation without persistence", async (t) => {
  const { e, body } = await fixture(t);
  e.GUILDBASE_ENV = "production";
  let calls = 0;
  e.TEST_COLLECTION_FETCH = async () => {
    calls++;
    return Response.json({ last_success_at: new Date(Date.parse(body.observed_at) + 1000).toISOString() });
  };
  assert.equal((await finish(e, body)).status, 409);
  assert.equal(calls, 1);
  await e.DB.prepare("UPDATE collection_job SET lease_until=0").run();
  assert.equal((await finish(e, body)).status, 409);
  assert.equal(calls, 1);
});

test("Pages confirmation uses a redirect mode supported by the deployed workerd date", async (t) => {
  const { e, body } = await fixture(t);
  e.GUILDBASE_ENV = "production";
  let calls = 0;
  e.TEST_COLLECTION_FETCH = async (url, options) => {
    calls++;
    if (options.redirect !== "manual") throw TypeError("Unsupported redirect mode for compatibility date");
    return Response.json({ last_success_at: body.observed_at });
  };
  const r = await finish(e, body);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).job.state, "succeeded");
  assert.equal(calls, 1);
});
test("Pages redirects fail closed without following or exposing the destination", async (t) => {
  const { e, body } = await fixture(t);
  e.GUILDBASE_ENV = "production";
  let calls = 0;
  e.TEST_COLLECTION_FETCH = async (url, options) => {
    calls++;
    assert.equal(options.redirect, "manual");
    return new Response(null, { status: 302, headers: { Location: "https://untrusted.invalid/private" } });
  };
  const r = await finish(e, body);
  assert.equal(r.status, 503);
  const payload = await r.json();
  assert.equal(payload.code, "pages_unavailable");
  assert.ok(!JSON.stringify(payload).includes("untrusted"));
  assert.equal(calls, 1);
  assert.equal((await Collection.status(e)).job.state, "running");
});
