// HTTP/database adapter integration; fixtures only, no real providers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { localDB } from "../backend/local-db.mjs";
const { handle } = await import(process.env.GUILDBASE_WORKER_MODULE || "../backend/worker.mjs");
async function fixture(t) {
  const DB = localDB();
  t.after(() => DB.close());
  const at = new Date().toISOString(),
    expires = new Date(Date.now() + 86400000).toISOString(),
    token = "a".repeat(64),
    csrf = "fixture-csrf";
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
  await DB.batch([
    DB.prepare("INSERT INTO participants VALUES (?,?,?,?)").bind("person", "Fixture", "fixture-private", at),
    DB.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?,NULL)").bind(
      "account",
      "https://oauth.battle.net",
      "fixture-subject",
      "person",
      "Fixture",
      at,
      at,
    ),
    DB.prepare("INSERT INTO account_preferences(account_id) VALUES (?)").bind("account"),
    DB.prepare("INSERT INTO account_sessions VALUES (?,?,?,?,?,?)").bind(hash, "session", "account", csrf, at, expires),
    DB.prepare("INSERT INTO participant_characters VALUES (?,?)").bind("person", "one"),
    DB.prepare("INSERT INTO ownership_proofs VALUES (?,?,?,?,1)").bind("account", "one", at, expires),
  ]);
  const env = {
    DB,
    COLLECTION_ENABLED: "true",
    GITHUB_COLLECTION_TOKEN: "fixture-only",
    TEST_ROSTER: { members: [{ id: "one" }] },
    TEST_COLLECTION_FETCH: async () => new Response(null, { status: 204 }),
  };
  const call = (ctx, csrfValue = csrf) =>
    handle(
      new Request("https://fixture/collection/refresh", {
        method: "POST",
        headers: {
          Origin: "https://fixture",
          Cookie: "__Host-guildbase-session=" + token,
          "X-GuildBase-CSRF": csrfValue,
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
      env,
      new Date(),
      ctx,
    );
  return { env, call };
}
test("authenticated HTTP clicks share the real atomic run and background dispatch exactly once", async (t) => {
  const s = await fixture(t),
    tasks = [];
  let calls = 0,
    release;
  s.env.TEST_COLLECTION_FETCH = async () => {
    calls++;
    return new Promise((resolve) => (release = resolve));
  };
  const ctx = { waitUntil: (task) => tasks.push(task) };
  const [a, b] = await Promise.all([s.call(ctx), s.call(ctx)]);
  assert.equal(a.status, 202);
  assert.equal(b.status, 202);
  const [x, y] = await Promise.all([a.json(), b.json()]);
  assert.equal(x.job.request_id, y.job.request_id);
  assert.notEqual(x.shared, y.shared);
  assert.equal(calls, 1);
  assert.equal(tasks.length, 1);
  release(new Response(null, { status: 204 }));
  await Promise.all(tasks);
  const again = await (await s.call(ctx)).json();
  assert.equal(again.shared, true);
  assert.equal(again.job.request_id, x.job.request_id);
  assert.equal(calls, 1);
});
test("real dispatch rate limit is persisted, maps to 503 on retry and never redispatches blindly", async (t) => {
  const s = await fixture(t);
  let calls = 0;
  s.env.TEST_COLLECTION_FETCH = async () => {
    calls++;
    return new Response("{}", { status: 429, headers: { "Retry-After": "120" } });
  };
  const first = await s.call();
  assert.equal(first.status, 202);
  assert.equal((await first.json()).job.state, "queued");
  const second = await s.call();
  assert.equal(second.status, 503);
  assert.match((await second.json()).error, /GitHub/);
  assert.equal(calls, 1);
  const row = await s.env.DB.prepare("SELECT * FROM collection_job").first();
  assert.equal(row.state, "failed");
  assert.ok(row.retry_at > Date.now());
});
test("real ambiguous dispatch remains queued and joins the same request on retry", async (t) => {
  const s = await fixture(t);
  let calls = 0;
  s.env.TEST_COLLECTION_FETCH = async () => {
    calls++;
    throw Error("fixture timeout");
  };
  const first = await (await s.call()).json(),
    retry = await (await s.call()).json();
  assert.equal(retry.job.request_id, first.job.request_id);
  assert.equal(retry.shared, true);
  assert.equal(retry.job.state, "queued");
  assert.equal(calls, 1);
});
test("membership and CSRF remain at the HTTP boundary before coordination", async (t) => {
  const s = await fixture(t);
  let calls = 0;
  s.env.TEST_COLLECTION_FETCH = async () => {
    calls++;
    return new Response(null, { status: 204 });
  };
  assert.equal((await s.call(undefined, "wrong-csrf")).status, 403);
  await s.env.DB.prepare("DELETE FROM ownership_proofs").run();
  assert.equal((await s.call()).status, 403);
  assert.equal(calls, 0);
  assert.equal((await s.env.DB.prepare("SELECT COUNT(*) n FROM collection_job").first()).n, 0);
});
