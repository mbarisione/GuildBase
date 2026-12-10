import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createNodeSqliteDatabase,
  D1_MAX_BOUND_PARAMETERS,
  D1_MAX_STATEMENT_BYTES,
} from "../../../platform/node/sqlite-database.ts";
import { recordingDatabase } from "../../../testing/recording-database.ts";
import { createCollectionRepository } from "./collection-repository.ts";

function setup() {
  const inner = createNodeSqliteDatabase();
  const db = recordingDatabase(inner);
  return { inner, db, repository: createCollectionRepository(db) };
}

async function runningJob(repository: ReturnType<typeof createCollectionRepository>) {
  const job = await repository.create("11111111-1111-1111-1111-111111111111", "7");
  assert.ok(job);
  assert.equal(job.state, "running");
  return job;
}

test("a snapshot write is one statement per snapshot with a fixed number of binds, however large the bodies", async () => {
  const { inner, db, repository } = setup();
  await runningJob(repository);
  const snapshots = ["site.json", "dashboard.json", "craftables.0123456789ab.json"].map((name) => ({
    name,
    body: JSON.stringify({ padding: "x".repeat(250_000) }),
  }));
  const changes = await repository.commitFinish({
    requestId: "11111111-1111-1111-1111-111111111111",
    runId: "7",
    success: true,
    observedAt: "2026-12-05T20:00:00.000Z",
    snapshots,
  });
  assert.equal(changes, 1);
  const batch = db.batches.at(-1) ?? [];
  assert.equal(batch.length, 2 + snapshots.length + 4);
  for (const statement of batch) {
    assert.ok(statement.values.length <= D1_MAX_BOUND_PARAMETERS, statement.sql);
    assert.ok(Buffer.byteLength(statement.sql) < D1_MAX_STATEMENT_BYTES, statement.sql);
  }
  assert.deepEqual(
    batch.slice(2, 5).map((statement) => statement.values.length),
    [4, 4, 4],
  );
  const stored = await repository.snapshot("site.json");
  assert.equal(stored, snapshots[0]?.body);
  inner.close();
});

test("a failed finish writes no snapshot and keeps the previous one", async () => {
  const { inner, repository } = setup();
  await runningJob(repository);
  const body = JSON.stringify({ members: [1] });
  await repository.commitFinish({
    requestId: "11111111-1111-1111-1111-111111111111",
    runId: "7",
    success: true,
    observedAt: "2026-12-05T20:00:00.000Z",
    snapshots: [{ name: "site.json", body }],
  });
  const next = await repository.create("22222222-2222-2222-2222-222222222222", "8");
  assert.ok(next);
  await repository.commitFinish({
    requestId: "22222222-2222-2222-2222-222222222222",
    runId: "8",
    success: false,
    observedAt: null,
    snapshots: null,
  });
  assert.equal(await repository.snapshot("site.json"), body);
  assert.equal((await repository.current())?.state, "failed");
  inner.close();
});

test("a finish for a superseded run is rejected by the guard and writes nothing", async () => {
  const { inner, repository } = setup();
  await runningJob(repository);
  await assert.rejects(
    repository.commitFinish({
      requestId: "11111111-1111-1111-1111-111111111111",
      runId: "other",
      success: true,
      observedAt: "2026-12-05T20:00:00.000Z",
      snapshots: [{ name: "site.json", body: "{}" }],
    }),
  );
  assert.equal(await repository.snapshot("site.json"), null);
  inner.close();
});

test("create returns null while a lease is active and the first job otherwise", async () => {
  const { inner, repository } = setup();
  assert.ok(await repository.create("11111111-1111-1111-1111-111111111111", null));
  assert.equal(await repository.create("22222222-2222-2222-2222-222222222222", null), null);
  inner.close();
});

test("cleanup removes old receipts, stale probes and expired snapshots only", async () => {
  const { inner, repository } = setup();
  const put = (key: string, value: string) =>
    inner.prepare("INSERT INTO collector_metadata(key,value_json) VALUES(?,?)").bind(key, value).run();
  await put("collection-result:old", JSON.stringify({ requested_at: "2026-01-01T00:00:00.000Z" }));
  await put("collection-result:new", JSON.stringify({ requested_at: "2026-12-01T00:00:00.000Z" }));
  await put("collection-probe:old", "0");
  await put("collection-probe:new", String(Date.now()));
  await put("collection-snapshot:observed", JSON.stringify("2026-01-01T00:00:00.000Z"));
  await put("collection-snapshot:site.json", "{}");
  await put("other", "kept");
  await repository.cleanup("2026-06-01T00:00:00.000Z");
  const keys = (await inner.prepare("SELECT key FROM collector_metadata ORDER BY key").all<{ key: string }>()).results;
  assert.deepEqual(
    keys.map((row) => row.key),
    ["collection-probe:new", "collection-result:new", "other"],
  );
  inner.close();
});
