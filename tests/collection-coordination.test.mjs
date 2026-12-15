// Application-only fixtures: no HTTP, DB, Cloudflare, configuration or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coordinateCollection, CollectionCoordinationError } from "../backend/collection-coordination.mts";
const NOW = Date.parse("2030-01-15T12:00:00Z");
const manual = { kind: "manual" },
  workflow = (runId = "42", requested = null, createdAt = null) => ({ kind: "workflow", runId, requested, createdAt });
function run(patch = {}) {
  return {
    request_id: "old-request",
    run_id: null,
    state: "queued",
    requested_at: new Date(NOW).toISOString(),
    observed_at: null,
    finished_at: null,
    error: "",
    retry_at: 0,
    ...patch,
  };
}
function memory(initial = null) {
  let record = initial,
    clock = NOW,
    serial = 0;
  const calls = [];
  const ports = {
    runs: {
      expire: async () => {
        calls.push("expire");
      },
      current: async () => record,
      expireAndRead: async () => {
        await ports.runs.expire();
        return ports.runs.current();
      },
      tryCreate: async (runId) => {
        calls.push(["create", runId]);
        if (record && (["queued", "running"].includes(record.state) || record.retry_at > clock)) return null;
        record = run({ request_id: "request-" + ++serial, run_id: runId, state: runId ? "running" : "queued" });
        return record;
      },
      tryClaim: async (requestId, runId) => {
        calls.push(["claim", requestId, runId]);
        if (record?.request_id !== requestId || record.state !== "queued" || record.run_id !== null) return null;
        record = { ...record, state: "running", run_id: runId };
        return record;
      },
    },
    now: () => clock,
    dispatcher: {
      available: true,
      start: async (job) => {
        calls.push(["dispatch", job.request_id]);
      },
    },
  };
  return {
    ports,
    calls,
    get record() {
      return record;
    },
    set record(value) {
      record = value;
    },
    advance: (ms) => (clock += ms),
  };
}
const dispatches = (s) => s.calls.filter((c) => Array.isArray(c) && c[0] === "dispatch");
test("manual start reserves a run before one dispatch and exposes the unchanged public shape", async () => {
  const s = memory(),
    result = await coordinateCollection(manual, s.ports);
  assert.equal(result.shared, false);
  assert.equal(result.job.request_id, "request-1");
  assert.equal(result.job.run_id, null);
  assert.equal(result.job.state, "queued");
  assert.deepEqual(s.calls, ["expire", ["create", null], ["dispatch", "request-1"]]);
  assert.equal("retry_at" in result.job, false);
});
test("manual clicks join queued or running work without dispatching", async () => {
  for (const state of ["queued", "running"]) {
    const s = memory(run({ state })),
      r = await coordinateCollection(manual, s.ports);
    assert.equal(r.shared, true);
    assert.equal(r.job.request_id, "old-request");
    assert.equal(dispatches(s).length, 0);
  }
});
test("concurrent requests use one atomic winner; signed runners claim once and join thereafter", async () => {
  const s = memory(),
    [a, b] = await Promise.all([coordinateCollection(manual, s.ports), coordinateCollection(manual, s.ports)]);
  assert.equal(a.job.request_id, b.job.request_id);
  assert.notEqual(a.shared, b.shared);
  assert.equal(dispatches(s).length, 1);
  const claim = await coordinateCollection(workflow("42", a.job.request_id), s.ports);
  assert.equal(claim.collect, true);
  assert.equal(claim.job.run_id, "42");
  assert.equal((await coordinateCollection(workflow("42", a.job.request_id), s.ports)).collect, false);
  assert.equal((await coordinateCollection(workflow("43"), s.ports)).collect, false);
});
test("scheduled run starts directly without dispatch credentials or a network port", async () => {
  const s = memory();
  delete s.ports.dispatcher;
  const r = await coordinateCollection(workflow(), s.ports);
  assert.equal(r.collect, true);
  assert.equal(r.job.state, "running");
  assert.equal(r.job.run_id, "42");
});
test("an old queued trigger and a superseded request cannot restart or claim newer work", async () => {
  const s = memory(run({ state: "succeeded", finished_at: new Date(NOW).toISOString() }));
  assert.equal(
    (await coordinateCollection(workflow("42", null, new Date(NOW - 1).toISOString()), s.ports)).collect,
    false,
  );
  assert.equal((await coordinateCollection(workflow("42", "wrong-request"), s.ports)).collect, false);
  assert.deepEqual(s.calls, ["expire", "expire"]);
});
test("a lost queued-claim race reports no collection and returns the atomic winner", async () => {
  const s = memory(run());
  s.ports.runs.tryClaim = async () => {
    s.record = run({ state: "running", run_id: "other" });
    return null;
  };
  const r = await coordinateCollection(workflow(), s.ports);
  assert.equal(r.collect, false);
  assert.equal(r.job.run_id, "other");
});
test("retry deadlines block manual creation; a later explicit request starts without freshness throttling", async () => {
  const s = memory(run({ state: "failed", retry_at: NOW + 120000, error: "Fixture rate limit" }));
  await assert.rejects(
    coordinateCollection(manual, s.ports),
    (e) => e instanceof CollectionCoordinationError && e.reason === "retry_later" && e.message === "Fixture rate limit",
  );
  assert.equal(dispatches(s).length, 0);
  s.advance(120001);
  assert.equal((await coordinateCollection(manual, s.ports)).shared, false);
  const fresh = memory(
    run({ state: "succeeded", observed_at: new Date(NOW).toISOString(), finished_at: new Date(NOW).toISOString() }),
  );
  assert.equal((await coordinateCollection(manual, fresh.ports)).shared, false);
});
test("missing dispatch configuration fails before persistence even when a run exists", async () => {
  const s = memory(run());
  s.ports.dispatcher.available = false;
  await assert.rejects(coordinateCollection(manual, s.ports), (e) => e.reason === "dispatch_unconfigured");
  assert.deepEqual(s.calls, []);
});
test("definitive dispatch failure keeps original response identity and honors persisted retry state", async () => {
  const s = memory();
  s.ports.dispatcher.start = async (job) => {
    s.calls.push(["dispatch", job.request_id]);
    s.record = { ...s.record, state: "failed", error: "Fixture failed dispatch", retry_at: NOW + 120000 };
  };
  const r = await coordinateCollection(manual, s.ports);
  assert.equal(r.job.state, "queued");
  assert.equal(r.shared, false);
  assert.equal(s.record.state, "failed");
  await assert.rejects(coordinateCollection(manual, s.ports), (e) => e.reason === "retry_later");
  assert.equal(dispatches(s).length, 1);
});
test("unexpected adapter failure leaves the committed run recoverable and a retry joins without redispatch", async () => {
  const s = memory();
  s.ports.dispatcher.start = async (job) => {
    s.calls.push(["dispatch", job.request_id]);
    throw Error("Fixture adapter unavailable");
  };
  await assert.rejects(coordinateCollection(manual, s.ports), /Fixture adapter unavailable/);
  const id = s.record.request_id;
  const retry = await coordinateCollection(manual, s.ports);
  assert.equal(retry.shared, true);
  assert.equal(retry.job.request_id, id);
  assert.equal(dispatches(s).length, 1);
});
test("empty or losing store results retain optional-job response semantics", async () => {
  const s = memory();
  s.ports.runs.tryCreate = async () => null;
  assert.deepEqual(await coordinateCollection(manual, s.ports), { job: null, shared: true });
  assert.deepEqual(await coordinateCollection(workflow(), s.ports), { collect: false });
  assert.deepEqual(await coordinateCollection(workflow("42", "missing"), s.ports), { collect: false, job: null });
});
