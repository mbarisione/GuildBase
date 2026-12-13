import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync(new URL("../scripts/collection_pipeline.cjs", import.meta.url), "utf8");
function runner(responses) {
  const bodies = [],
    delays = [],
    logs = [];
  let calls = 0,
    tokens = 0;
  const module = { exports: {} };
  vm.runInNewContext(source, {
    module,
    require: () => ({ readFileSync: () => JSON.stringify({ last_success_at: "2030-01-01T00:00:00Z" }) }),
    AbortSignal,
    fetch: async (url, request) => {
      bodies.push(JSON.parse(request.body));
      const next = responses[Math.min(calls++, responses.length - 1)];
      return Response.json(next.body, { status: next.status });
    },
    setTimeout: (resolve) => {
      delays.push(true);
      resolve();
    },
  });
  const args = {
    context: { payload: { inputs: {} }, runId: 42 },
    core: {
      getIDToken: async () => {
        tokens++;
        return "private fixture token";
      },
      setSecret() {},
      info: (m) => logs.push(m),
    },
    stage: "finish",
    requestId: "fixed-request",
    success: true,
  };
  return {
    run: () => module.exports(args),
    bodies,
    delays,
    logs,
    get calls() {
      return calls;
    },
    get tokens() {
      return tokens;
    },
  };
}
test("bounded delayed Pages confirmation reuses request/run/observation without collection or deployment", async () => {
  const r = runner([
    { status: 503, body: { code: "pages_stale" } },
    { status: 503, body: { code: "pages_fetch_failed" } },
    { status: 200, body: { job: { state: "succeeded" } } },
  ]);
  assert.equal((await r.run()).job.state, "succeeded");
  assert.equal(r.calls, 3);
  assert.equal(r.delays.length, 2);
  assert.deepEqual(r.bodies, [r.bodies[0], r.bodies[0], r.bodies[0]]);
  assert.equal(r.tokens, 3);
});
test("persistent stale visibility exhausts four attempts and retains a safe failure signal", async () => {
  const r = runner([{ status: 503, body: { code: "pages_stale", error: "private snapshot content" } }]);
  await assert.rejects(r.run(), /HTTP 503; pages_stale/);
  assert.equal(r.calls, 4);
  assert.equal(r.delays.length, 3);
  assert.ok(!r.logs.join().includes("private"));
});
test("ownership conflicts, permanent Pages failures and internal persistence failures never retry", async () => {
  for (const [status, code] of [
    [409, null],
    [503, "persistence_failed"],
    [503, "pages_invalid"],
    [503, "pages_unavailable"],
    [400, null],
  ]) {
    const r = runner([{ status, body: { code, error: "private details" } }]);
    await assert.rejects(r.run(), (e) => !e.message.includes("private"));
    assert.equal(r.calls, 1);
    assert.equal(r.delays.length, 0);
  }
});
