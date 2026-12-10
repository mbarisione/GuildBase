// Local synthetic benchmark only. No credentials, HTTP, Wrangler or remote DB.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { localDB } from "../backend/local-db.mjs";
import { bookingCutoff } from "../backend/calendar.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, "artifacts/backend-query-baseline-phase5");
fs.mkdirSync(out, { recursive: true });
const NOW = new Date("2030-01-15T20:30:00Z"),
  DAY = "2030-01-15";
const started = performance.now();
function budget() {
  assert.ok(
    performance.now() - started < 30000,
    "Local benchmark exceeded its 30-second budget; inspect partial report, do not loop",
  );
}
const ITERATIONS = 400,
  BATCHES = 7,
  WARMUP = 50;
const INDEX = "phase5_candidate_booking_active";
const INDEX_SQL = `CREATE INDEX ${INDEX} ON groups(slot,starts_at) WHERE cancelled=0`;
const sources = {
  collection: fs.readFileSync(path.join(root, "backend/collection.mjs"), "utf8"),
  worker: fs.readFileSync(path.join(root, "backend/worker.mjs"), "utf8"),
};
function extract(source, pattern) {
  const match = pattern.exec(source);
  assert.ok(match, "Query source shape changed; review selection before benchmarking");
  return { sql: match[1], line: source.slice(0, match.index).split("\n").length };
}
const state = extract(sources.collection, /"(SELECT \* FROM collection_job WHERE id=1)"/);
const snapshot = extract(
  sources.collection.slice(sources.collection.indexOf("async function snapshotResponse")),
  /"(SELECT value_json FROM collector_metadata WHERE key=\?)"/,
);
snapshot.line +=
  sources.collection.slice(0, sources.collection.indexOf("async function snapshotResponse")).split("\n").length - 1;
const guard = extract(sources.worker, /`(\(SELECT COUNT\(\*\) FROM groups g LEFT JOIN day_proposals[^`]+)`/);
const queries = [
  { id: "collection-current", file: "backend/collection.mjs", ...state, parameters: [] },
  { id: "stored-snapshot", file: "backend/collection.mjs", ...snapshot, parameters: ["collection-snapshot:site.json"] },
  {
    id: "booking-day-cap",
    file: "backend/worker.mjs",
    ...guard,
    sql: "SELECT " + guard.sql + " AS allowed",
    parameters: [DAY, NOW.toISOString(), bookingCutoff(NOW)],
  },
];
const tables = [
  "participants",
  "participant_characters",
  "collection_job",
  "collector_metadata",
  "groups",
  "day_proposals",
  "proposal_instances",
  "reservations",
];
const sha = (value) => crypto.createHash("sha256").update(value).digest("hex");
async function populate(db, perDay, activePerDay) {
  let batch = [];
  async function add(sql, ...values) {
    batch.push(db.prepare(sql).bind(...values));
    if (batch.length >= 500) {
      budget();
      await db.batch(batch);
      batch = [];
    }
  }
  for (let i = 0; i < 12; i++) {
    await add(
      "INSERT INTO participants VALUES (?,?,?,?)",
      "member-" + i,
      "Synthetic " + i,
      "synthetic-token-" + i,
      NOW.toISOString(),
    );
    await add("INSERT INTO participant_characters VALUES (?,?)", "member-" + i, "character-" + i);
  }
  await add(
    "INSERT INTO collection_job VALUES (1,?,?,?,?,?,?,?,?,?)",
    "synthetic-request",
    "42",
    "running",
    NOW.toISOString(),
    NOW.getTime() + 1800000,
    NOW.toISOString(),
    null,
    "",
    0,
  );
  const payload = JSON.stringify({
    schema_version: 1,
    last_success_at: NOW.toISOString(),
    members: Array.from({ length: 12 }, (_, i) => ({
      id: "character-" + i,
      name: "Synthetic " + i,
      padding: "x".repeat(5000),
    })),
    events: [],
  });
  for (const name of ["site.json", "dashboard.json"])
    await add("INSERT INTO collector_metadata VALUES (?,?)", "collection-snapshot:" + name, payload);
  await add(
    "INSERT INTO collector_metadata VALUES (?,?)",
    "collection-snapshot:observed",
    JSON.stringify(NOW.toISOString()),
  );
  for (let i = 0; i < 2880; i++)
    await add(
      "INSERT INTO collector_metadata VALUES (?,?)",
      "collection-result:synthetic-" + i,
      JSON.stringify({ request_id: "synthetic-" + i, state: "succeeded", requested_at: NOW.toISOString() }),
    );
  for (let i = 0; i < 2000; i++)
    await add(
      "INSERT INTO collector_metadata VALUES (?,?)",
      "item:synthetic-" + i,
      JSON.stringify({ id: i, name: "Synthetic item " + i, padding: "x".repeat(64) }),
    );
  // Dates are interleaved to avoid an insertion order already sorted by day.
  for (let k = 0; k < perDay; k++)
    for (let day = 0; day < 30; day++) {
      const date = new Date(Date.parse(DAY + "T12:00:00Z") + (day - 23) * 86400000).toISOString().slice(0, 10);
      const hour = k % 2 === 0 ? "21" : "23",
        starts = new Date(date + "T" + hour + ":00:00+01:00").toISOString();
      const digest = sha(date + ":" + k),
        slot =
          k === 0
            ? date + "_21:00"
            : [
                digest.slice(0, 8),
                digest.slice(8, 12),
                digest.slice(12, 16),
                digest.slice(16, 20),
                digest.slice(20, 32),
              ].join("-");
      const cancelled = k >= activePerDay ? 1 : 0,
        owner = "member-" + ((day + k) % 12);
      await add(
        "INSERT INTO groups VALUES (?,?,?,?,?,?,?)",
        slot,
        starts,
        "synthetic-dungeon",
        owner,
        2,
        cancelled,
        NOW.toISOString(),
      );
      if (k !== 0)
        await add(
          "INSERT INTO day_proposals(slot,departure_day,suggested_time,expires_at) VALUES (?,?,?,?)",
          slot,
          date,
          hour + ":00",
          new Date(Date.parse(date + "T00:00:00+01:00") + 86400000).toISOString(),
        );
      for (const current of [0, 1])
        await add(
          "INSERT INTO proposal_instances VALUES (?,?,?,?,?,?,?,?,?,?)",
          (current ? "current:" : "history:") + slot,
          slot,
          starts,
          "synthetic-dungeon",
          owner,
          current + 1,
          cancelled,
          current,
          NOW.toISOString(),
          NOW.toISOString(),
        );
      if (!cancelled)
        for (let seat = 0; seat < 5; seat++) {
          const member = (day + k + seat) % 12;
          await add(
            "INSERT INTO reservations VALUES (?,?,?,?,?,?)",
            slot,
            "member-" + member,
            "character-" + member,
            seat,
            2,
            NOW.toISOString(),
          );
        }
    }
  if (batch.length) await db.batch(batch);
  return Buffer.byteLength(payload);
}
async function dataset(db) {
  const counts = {},
    hash = crypto.createHash("sha256");
  for (const table of tables) {
    const rows = (await db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all()).results;
    counts[table] = rows.length;
    hash.update(table + "\n" + JSON.stringify(rows));
  }
  counts.active_groups = (await db.prepare("SELECT COUNT(*) n FROM groups WHERE cancelled=0").first()).n;
  return { counts, sha256: hash.digest("hex") };
}
async function plans(db) {
  return Object.fromEntries(
    await Promise.all(
      queries.map(async (q) => [
        q.id,
        (
          await db
            .prepare("EXPLAIN QUERY PLAN " + q.sql)
            .bind(...q.parameters)
            .all()
        ).results,
      ]),
    ),
  );
}
async function values(db) {
  return Object.fromEntries(
    await Promise.all(
      queries.map(async (q) => [
        q.id,
        sha(
          JSON.stringify(
            await db
              .prepare(q.sql)
              .bind(...q.parameters)
              .first(),
          ),
        ),
      ]),
    ),
  );
}
async function measure(db) {
  const samples = {};
  for (const q of queries) {
    const read = () =>
      db
        .prepare(q.sql)
        .bind(...q.parameters)
        .first();
    for (let i = 0; i < WARMUP; i++) await read();
    samples[q.id] = [];
    for (let batch = 0; batch < BATCHES; batch++) {
      budget();
      const start = performance.now();
      for (let i = 0; i < ITERATIONS; i++) await read();
      samples[q.id].push(((performance.now() - start) * 1000) / ITERATIONS);
    }
  }
  return samples;
}
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    median_us: sorted[Math.floor(sorted.length / 2)],
    p95_batch_mean_us: sorted[Math.ceil(sorted.length * 0.95) - 1],
    min_batch_mean_us: sorted[0],
    max_batch_mean_us: sorted.at(-1),
    samples_us: values,
  };
}
async function indexes(db) {
  const result = {};
  for (const table of tables) {
    result[table] = (await db.prepare("PRAGMA index_list('" + table + "')").all()).results;
  }
  return result;
}
const report = {
  synthetic: true,
  local_only: true,
  now: NOW.toISOString(),
  node: process.version,
  platform: process.platform,
  cpu: os.cpus()[0]?.model,
  dataset_dates: { past_days: 23, future_days_after_today: 6, dates_total: 30 },
  queries,
  method: {
    iterations_per_batch: ITERATIONS,
    batches_per_phase: BATCHES,
    warmup_per_query: WARMUP,
    phases: ["baseline-A1", "candidate-B1", "candidate-B2", "baseline-A2"],
    timer: "performance.now, prepare+execute+materialize+adapter promise; warm cache; no network",
    candidate_sql: INDEX_SQL,
    decision_rule:
      "Require material improvement in representative data (at least 20% and 100us median saving), not only cancellation stress.",
  },
  datasets: [],
};
for (const profile of [
  { name: "representative", perDay: 3, activePerDay: 2 },
  { name: "cancellation-stress", perDay: 300, activePerDay: 3 },
]) {
  const db = localDB();
  try {
    const payloadBytes = await populate(db, profile.perDay, profile.activePerDay);
    await db.prepare("ANALYZE").run();
    const before = await dataset(db),
      checksums = await values(db);
    const record = {
      profile,
      snapshot_bytes: payloadBytes,
      dataset: before,
      indexes_before: await indexes(db),
      phases: [],
    };
    if (!report.sqlite) {
      report.sqlite = await db.prepare("SELECT sqlite_version() version,sqlite_source_id() source_id").first();
      report.pragmas = {};
      for (const name of ["journal_mode", "page_size", "cache_size", "temp_store", "automatic_index"])
        report.pragmas[name] = await db.prepare("PRAGMA " + name).first();
    }
    for (const phase of report.method.phases) {
      if (phase === "candidate-B1") {
        await db.prepare(INDEX_SQL).run();
        await db.prepare("ANALYZE").run();
      }
      if (phase === "baseline-A2") {
        await db.prepare("DROP INDEX " + INDEX).run();
        await db.prepare("ANALYZE").run();
      }
      assert.deepEqual(await values(db), checksums, "Result changed under " + phase);
      record.phases.push({ phase, plans: await plans(db), timings: await measure(db) });
    }
    assert.deepEqual(await dataset(db), before, "Application data changed during benchmark");
    record.result_checksums = checksums;
    record.results_equivalent = true;
    record.data_unchanged = true;
    record.summary = {};
    for (const q of queries) {
      const baseline = stats(
          record.phases.filter((p) => p.phase.startsWith("baseline")).flatMap((p) => p.timings[q.id]),
        ),
        candidate = stats(record.phases.filter((p) => p.phase.startsWith("candidate")).flatMap((p) => p.timings[q.id]));
      record.summary[q.id] = {
        baseline,
        candidate,
        median_saving_us: baseline.median_us - candidate.median_us,
        median_improvement_percent: (100 * (baseline.median_us - candidate.median_us)) / baseline.median_us,
      };
    }
    report.datasets.push(record);
    fs.writeFileSync(path.join(out, "results.json"), JSON.stringify(report, null, 2));
    console.log(
      JSON.stringify({
        profile: profile.name,
        counts: before.counts,
        summary: Object.fromEntries(
          Object.entries(record.summary).map(([k, v]) => [
            k,
            {
              baseline_us: v.baseline.median_us,
              candidate_us: v.candidate.median_us,
              saving_us: v.median_saving_us,
              percent: v.median_improvement_percent,
            },
          ]),
        ),
      }),
    );
  } finally {
    db.close();
  }
}
const realistic = report.datasets[0].summary["booking-day-cap"];
report.recommendation =
  realistic.median_saving_us >= 100 && realistic.median_improvement_percent >= 20
    ? "Review candidate for one focused optimization; no schema was changed by this script"
    : "Keep application SQL and schema unchanged; preserve baseline for optional D1 verification";
fs.writeFileSync(path.join(out, "results.json"), JSON.stringify(report, null, 2));
console.log(report.recommendation);
