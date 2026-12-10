# Backend query baseline phase 5 (local review)

Base: `0cac0dba85ed865bac40d9767d7c05d780fc8c2f`.
Branch: `refactor/backend-query-baseline-phase5`.

The phase-4 notes and applicable AGENTS.md locations were checked; no instructions file was found. The base worktree was clean; other worktrees and contributor/refactor branches were preserved.

## Decision

**No application SQL, index or migration change.** The temporary candidate improved the realistic booking guard by only 1.446% (0.413 microseconds). The large improvement is confined to the deliberately extreme cancellation fixture. That is not sufficient evidence for a permanent index in the 10-12-member app.

Only a reproducible local benchmark, its npm command and this report are committed. The candidate index exists only in disposable in-memory databases and is dropped before closing them.

## Selected call sites and SQL

Selection is based on actual source paths/query shape, not production telemetry. Collection current() is used during manual/scheduled start/join and status reads. Its INTEGER PRIMARY KEY lookup is a useful already-efficient control.

snapshotResponse() reads the stored public snapshot in the isolated/test collection path. Production normally reads Pages/cache after a singleton publishedVersion() lookup; this benchmark does not claim that every production dashboard request reads this metadata blob.

The third query is the per-day cap guard inside /propose. Its LEFT JOIN plus COALESCE(day, substr(slot,...)) can prevent a selective departure-day lookup. It is measured as the exact read-only scalar expression from the guard, excluding _checks/transaction writes. The existing seat allocation and snapshot reservation/group joins were inspected but not selected as additional benchmark queries.

### collection-current

Source: `backend/collection.mjs:13`.

```sql
SELECT * FROM collection_job WHERE id=1
```

Parameters: `[]`.

### stored-snapshot

Source: `backend/collection.mjs:258`.

```sql
SELECT value_json FROM collector_metadata WHERE key=?
```

Parameters: `["collection-snapshot:site.json"]`.

### booking-day-cap

Source: `backend/worker.mjs:576`.

```sql
SELECT (SELECT COUNT(*) FROM groups g LEFT JOIN day_proposals d ON d.slot=g.slot WHERE g.cancelled=0 AND COALESCE(d.departure_day,substr(g.slot,1,10))=? AND ((d.slot IS NOT NULL AND d.expires_at>?) OR (d.slot IS NULL AND g.starts_at>?)))<3 AS allowed
```

Parameters: `["2030-01-15", "2030-01-15T20:30:00.000Z", "2030-01-15T19:30:00.000Z"]`.

## Fixed synthetic data

| Table / count | Representative | Cancellation stress |
| --- | ---: | ---: |
| participants | 12 | 12 |
| participant_characters | 12 | 12 |
| collection_job | 1 | 1 |
| collector_metadata | 4883 | 4883 |
| groups | 90 | 9000 |
| day_proposals | 60 | 8970 |
| proposal_instances | 180 | 18000 |
| reservations | 300 | 450 |
| active_groups | 60 | 90 |

Both profiles use 12 synthetic participants/characters, 30 consecutive winter Rome dates (23 preceding dates, today and the next six dates), one legacy timed slot per date, UUID day-proposal rows, current plus historical proposal instances, and five reservations per non-cancelled group. The stress case has 8,910 cancelled groups and only 90 non-cancelled groups; it is a scaling probe, not an observed workload. Daily non-cancelled counts never exceed three.

Each snapshot value is 60,753 UTF-8 bytes. Metadata includes 2,880 synthetic terminal collection receipts, 2,000 synthetic item records and three snapshot metadata rows. All identities, values and dates are generated offline; no live snapshot or database was read.

Dataset SHA-256 values:

- representative: `3d47c04987638f6bc54e9fec59824bc280c49f6659f1c2472837c20d2b77f391`.
- cancellation-stress: `c940311a3e3e77eed682c8052ed077c013eab15737eea8ee53cedbe66ddcd573`.

These hashes and per-query result fingerprints are asserted unchanged across all four phases. Result ordering, filtering and parameters are not changed; each measured query returns one row. The only experimental variable is the following local index:

```sql
CREATE INDEX phase5_candidate_booking_active ON groups(slot,starts_at) WHERE cancelled=0;
```

## Method and environment

Node v24.19.0; Windows; SQLite 3.53.3; CPU AMD Ryzen 7 5700X 8-Core Processor             .

SQLite source ID: `2026-06-26 20:14:12 d4c0e51e4aeb96955b99185ab9cde75c339e2c29c3f3f12428d364a10d782c62`.

PRAGMAs: `{"journal_mode":{"journal_mode":"memory"},"page_size":{"page_size":4096},"cache_size":{"cache_size":-2000},"temp_store":{"temp_store":0},"automatic_index":{"automatic_index":1}}`.

The existing backend/local-db.mjs harness initializes the current migrations in :memory: and enforces foreign keys. Data is seeded once per profile, ANALYZE is applied consistently, and measurements run baseline A1, candidate B1, candidate B2, baseline A2 on that same database. There are 50 warmups per query/phase, seven batches of 400 calls per phase, and 14 batch means per baseline/candidate summary. The median below is the median batch mean, not a single-call percentile. The raw report also records p95 of batch means and min/max; these are not endpoint latency percentiles.

Timing includes preparing the SQL, execution, result materialization and the existing asynchronous local adapter. It excludes HTTP, authentication, hashing/ETag generation, publication, booking writes, contention and network/D1 latency. The benchmark has a 30-second execution cap. One fixture correction aligned the final horizon and expiry with the inspected seven-day calendar; the earlier exploratory report is retained locally, not used for final results.

The predeclared candidate threshold required at least 20% and 100 microseconds median saving on representative data. Unchanged-plan controls show ordinary timing variation, not benefits caused by an unrelated booking index.

## EXPLAIN QUERY PLAN and indexes

Baseline indexes are the existing collection_job INTEGER PRIMARY KEY, collector_metadata key primary-key autoindex, groups slot primary-key autoindex and day_proposals slot primary-key autoindex. day_proposals_date exists but the measured joined COALESCE guard does not use it. Full index inventories and complete plan rows are saved in the raw report.

### representative

| Query / phase | id | parent | notused | detail |
| --- | ---: | ---: | ---: | --- |
| collection-current / baseline-A1 | 2 | 0 | 33 | SEARCH collection_job USING INTEGER PRIMARY KEY (rowid=?) |
| stored-snapshot / baseline-A1 | 3 | 0 | 39 | SEARCH collector_metadata USING INDEX sqlite_autoindex_collector_metadata_1 (key=?) |
| booking-day-cap / baseline-A1 | 1 | 0 | 0 | SCAN CONSTANT ROW |
| booking-day-cap / baseline-A1 | 4 | 0 | 0 | SCALAR SUBQUERY 1 |
| booking-day-cap / baseline-A1 | 11 | 4 | 81 | SCAN g |
| booking-day-cap / baseline-A1 | 15 | 4 | 35 | SEARCH d USING INDEX sqlite_autoindex_day_proposals_1 (slot=?) LEFT-JOIN |
| collection-current / candidate-B1 | 2 | 0 | 33 | SEARCH collection_job USING INTEGER PRIMARY KEY (rowid=?) |
| stored-snapshot / candidate-B1 | 3 | 0 | 39 | SEARCH collector_metadata USING INDEX sqlite_autoindex_collector_metadata_1 (key=?) |
| booking-day-cap / candidate-B1 | 1 | 0 | 0 | SCAN CONSTANT ROW |
| booking-day-cap / candidate-B1 | 4 | 0 | 0 | SCALAR SUBQUERY 1 |
| booking-day-cap / candidate-B1 | 11 | 4 | 72 | SCAN g USING COVERING INDEX phase5_candidate_booking_active |
| booking-day-cap / candidate-B1 | 13 | 4 | 35 | SEARCH d USING INDEX sqlite_autoindex_day_proposals_1 (slot=?) LEFT-JOIN |
### cancellation-stress

| Query / phase | id | parent | notused | detail |
| --- | ---: | ---: | ---: | --- |
| collection-current / baseline-A1 | 2 | 0 | 33 | SEARCH collection_job USING INTEGER PRIMARY KEY (rowid=?) |
| stored-snapshot / baseline-A1 | 3 | 0 | 39 | SEARCH collector_metadata USING INDEX sqlite_autoindex_collector_metadata_1 (key=?) |
| booking-day-cap / baseline-A1 | 1 | 0 | 0 | SCAN CONSTANT ROW |
| booking-day-cap / baseline-A1 | 4 | 0 | 0 | SCALAR SUBQUERY 1 |
| booking-day-cap / baseline-A1 | 11 | 4 | 146 | SCAN g |
| booking-day-cap / baseline-A1 | 15 | 4 | 42 | SEARCH d USING INDEX sqlite_autoindex_day_proposals_1 (slot=?) LEFT-JOIN |
| collection-current / candidate-B1 | 2 | 0 | 33 | SEARCH collection_job USING INTEGER PRIMARY KEY (rowid=?) |
| stored-snapshot / candidate-B1 | 3 | 0 | 39 | SEARCH collector_metadata USING INDEX sqlite_autoindex_collector_metadata_1 (key=?) |
| booking-day-cap / candidate-B1 | 1 | 0 | 0 | SCAN CONSTANT ROW |
| booking-day-cap / candidate-B1 | 4 | 0 | 0 | SCALAR SUBQUERY 1 |
| booking-day-cap / candidate-B1 | 11 | 4 | 78 | SCAN g USING COVERING INDEX phase5_candidate_booking_active |
| booking-day-cap / candidate-B1 | 13 | 4 | 42 | SEARCH d USING INDEX sqlite_autoindex_day_proposals_1 (slot=?) LEFT-JOIN |

The candidate replaces the groups table scan with a covering scan of non-cancelled groups; the day-proposals lookup still uses its slot primary key. This does not turn the COALESCE date predicate into an indexed day seek. The other two query plans are unchanged.

## Measured times (microseconds per query)

| Profile | Query | Baseline median | Candidate median | Saving | Improvement |
| --- | --- | ---: | ---: | ---: | ---: |
| representative | collection-current | 10.437 | 10.480 | -0.044 | -0.419% |
| representative | stored-snapshot | 9.962 | 10.808 | -0.847 | -8.500% |
| representative | booking-day-cap | 28.597 | 28.184 | 0.413 | 1.446% |
| cancellation-stress | collection-current | 10.537 | 10.741 | -0.204 | -1.936% |
| cancellation-stress | stored-snapshot | 15.473 | 15.385 | 0.088 | 0.569% |
| cancellation-stress | booking-day-cap | 254.998 | 44.370 | 210.627 | 82.600% |

Positive improvement percentages mean faster; negative values mean slower. Control-query variations with unchanged plans are not attributed to the candidate index.

## Reproduction and limits

```powershell
npm.cmd run bench:backend:queries
npm.cmd run check:backend
git diff --check
```

The benchmark extracts its three queries from the current source, failing if the expected shapes disappear. Raw samples, row/index inventories, exact plans, dataset hashes, result hashes, runtime versions and method are written to ignored artifacts/backend-query-baseline-phase5/results.json. No database or credentials are persisted. Package dependencies and lockfile are unchanged.

**Local SQLite conclusions:** both key lookups already use primary keys; the booking guard scans groups; the partial covering index narrows that scan; all observed results/data are equivalent; representative savings are immaterial and stress-only savings are substantial.

**Not verified on D1:** planner/version/statistics, rows_read and billing impact, storage/cache behavior, prepare/SDK/network costs, write/index-maintenance cost, concurrent booking latency and real cancellation frequency. These require a separately authorized D1 check with representative data before any optimization decision. No D1 figures are inferred from SQLite EXPLAIN estimates or timings.

## Regression results

npm.cmd run check:backend passed strict type-checking, formatting, source tests,
standalone Worker build and generated-Worker tests. Source: 192 passed plus one
bundle-only sandbox skip; generated Worker: all 193 passed. No failures.
git diff --check passed. No runtime backend file, SQL, schema, transaction,
filtering, result ordering or concurrency guarantee changed. No additional
regression test was added merely to mirror unchanged SQL; the benchmark itself
asserts exact result/data equivalence across phases.

No push, merge, deployment, remote database operation or live configuration
change was performed.
