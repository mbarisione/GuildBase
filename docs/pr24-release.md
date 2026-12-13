# PR #24 release: collection publication safety

Baseline: main 037426136a1b6100423add302b00301e40e143bf. Contributor commit
04f5b4cc416e82292f9993d219ae75bbbdc6b1c3 (Blacklotunz) remains an ancestor,
with its original authorship. PR #25/refactor work is deliberately excluded.

## Historical evidence

Actions run 48960184139, job 150587343840 (12 December 2026): Blizzard
collection completed in 41.86 seconds with 79 recorded requests, zero failures
and zero HTTP 429s. Pages reported successful publication, then finish returned
HTTP 503. Observation: 2026-12-12T09:54:16Z. The old response/log did not
distinguish delayed visibility, fetch failure and persistence failure; delayed
Pages visibility is a hypothesis, not a confirmed historical cause.

## Fixes and invariants

Keep PR #24's batched status/claim reads, INSERT RETURNING and hourly cleanup gate.
A matching stored ETag uses one small read. A body response reads content and its
stored ETag in one joined statement; legacy rows hash their actual content.

Finish keeps all writes in a single D1 batch. Constraint fences before and after
publication abort and roll back every snapshot/ETag/job write if eligibility is
lost. Exceptional re-read distinguishes a lost/expired lease (409), concurrent
successful duplicate (200), and an internal persistence failure (503). This
retains finish-only _checks fences for atomicity, unlike the unsafe no-op-only
approach. Successful writes still use one batch round trip.

Production confirmation emits only fixed diagnostic codes: pages_stale,
pages_fetch_failed, pages_unavailable, pages_invalid and persistence_failed.
No upstream body, header, token or guild data is included. A newer observation
or lost owner returns 409. Confirmation retries at most four POSTs, with waits
of 2, 5 and 10 seconds, for stale visibility/transient Pages failure only;
authentication/transport gets at most one recovery retry. Persistence/permanent
failures stop immediately. Request ID, run ID and observation are unchanged;
collection and deployment are never repeated by this confirmation loop.

## Verification and release gates

Deterministic HTTP tests run against source and generated Worker. They cover
body/ETag publication races, one-read 304s, old snapshots, lease expiry after
partial writes, ownership replacement, duplicate finish, safe diagnostics,
production Pages visibility transitions and bounded retry exhaustion.
The quality workflow explicitly includes the new test files.

Production/test bindings and migration status were checked read-only: no pending
migrations. Production Telegram remains true/channel; isolated test false/channel.
No schema changes or data reset are part of this release.

The local scripts discovery also encountered scripts/test_isolated_cloud.py,
a separate manual cloud harness requiring ignored state/acceptance/wrangler.json;
it was not configured or executed. The 88-test tests/ unit suite passed, as did
the other 36 scripts unit tests. Final JavaScript/build/CI and live evidence are
recorded separately in the release handoff and ignored release artifacts.

## Rollback

Recorded production Worker before this release:
6c4a02b4-292c-4a01-a678-da4732eec81b. Use the existing explicitly selected production
Wrangler target to roll back to that version if necessary; preserve production
bindings/secrets and Telegram settings. No migration rollback is needed.
If workflow code must be reverted, revert the release merge on main and publish
through the normal single collector/Pages run; do not reset accounts or snapshots.
