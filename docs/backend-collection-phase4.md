# Backend refactor phase 4: collection coordination (local review)

Base: 137cd78d15c510f7c5ed005770ce8ea02d6fd29b.
Branch: refactor/backend-collection-phase4. The phase-3 notes and applicable
AGENTS.md paths were checked; no instructions file was present. The base
worktree was clean. Other worktrees and contributor/refactor branches are
unchanged. Existing focused collection/auth baseline passed before editing.

## Entry-point trace

Manual: header action -> POST /collection/refresh -> existing CSRF/session and
guild ownership checks -> manual application command -> atomic queued-run
creation or join -> existing GitHub workflow dispatcher.

Scheduled: the existing GitHub Actions update.yml schedule/manual workflow
obtains its OIDC token and posts /collection/pipeline/claim. The unchanged
phase-3 typed callback boundary verifies the token and parses JSON. The verified
run ID, requested ID and trigger-created timestamp enter the workflow command.
Cloudflare's scheduled handler still handles Telegram/maintenance; it is not a
new character-collection scheduler. No workflow/schedule changed.

## Extracted application and ports

backend/collection-coordination.mts has no imports, HTTP requests/responses,
Cloudflare bindings, database, network, UUID generator or wall-clock access.
coordinateCollection accepts manual/workflow commands, a run-store port,
injected now() and optional dispatch port. Strict TypeScript checks the module
and compile-only command/port/result contracts.

Rules retained:
- Missing manual dispatch configuration fails before persistence.
- Expired work is classified before selecting a run.
- Manual requests try atomic creation; losers join the current run. Only the
  winner dispatches, after the queued record has committed.
- retry_at blocks manual requests using the injected clock. Later explicit
  requests have no freshness throttle, even after unchanged data.
- A trigger created no later than an already completed run joins that result;
  mismatched requested IDs cannot claim/restart newer work.
- Scheduled runs create running work directly without dispatch credentials, or
  atomically claim queued work. Already-running work, including a repeated
  callback from the same runner, never grants another collection.
- A lost claim race reports collect:false and the actual current run.
- Request/run IDs, optional-job distinctions, public fields, nulls and the
  first-response queued state remain unchanged.

Run-store port: expire, current, tryCreate(runId), tryClaim(requestId,runId).
Atomicity is an adapter requirement; the application does not replace guarded
writes with check-then-write logic. D1 batch creation/terminal receipts, retry
predicate, database clock, lease predicates and runner comparisons stay in
collection.mjs exactly as before.

Dispatch port: available and start(run). The adapter retains the exact GitHub
request, 15-second timeout, definitive 4xx failure persistence, 429/403 retry
handling, ambiguous 5xx/network behavior and waitUntil-versus-await lifetime.
There is no new retry framework or automatic ambiguous redispatch. Domain
reasons dispatch_unconfigured/retry_later map to the existing HTTP 503 at the
adapter; the application has no HTTP status or platform context.

Completion, snapshots, status recovery and publication remain outside the use
case. They only reuse the unchanged publicJob read-model projection now located
in the typed module. A deterministic source comparison verified all SQL/template
literals, the dispatch implementation and the entire finish function unchanged.

## Verification

Eleven pure in-memory cases exercise start, queued/running joins, atomic-winner
selection, schedule claiming, stale/mismatched callbacks, retry deadlines,
missing configuration, dispatch failures and omitted/null job responses. These
fixtures are not a substitute for SQL atomicity tests.
Four new HTTP/local-SQLite cases run through source and generated Worker entry
points: authenticated concurrent refresh/background dispatch once, rate-limit
persistence/503, ambiguous retry joining, and CSRF/membership rejection. Existing
JWT/scheduled callback, concurrent claim, expiration and stale publication
regressions remain intact. The phase-3 callback module is unchanged.

The first new HTTP fixture omitted participant_characters membership. Adding
that required fixture relation fixed its 403; authorization was not relaxed.
A compile-only expected-error comment was moved to the property reported by
tsc. Corrected focused checks: 27 passed; strict tsc passed.

Final commands/results:
- npm ci --no-audit --no-fund: passed; no dependency or lockfile change.
- npm run check:backend: passed strict type-check, formatting, source tests,
  standalone Worker build and generated-Worker tests.
- Source: 192 passed, one bundle-only sandbox skip, zero failures.
- Generated Worker: all 193 passed, zero skips/failures.
- git diff --check: passed.
- Bundle: 180,902 bytes; gzip 45,241 bytes; no external imports, same exports.

## Remaining coupling intentionally retained

collection.mjs still houses HTTP, persistence and dispatch adapters alongside
status/completion/publication. No wider module/repository reshuffle was made.
The GitHub adapter still combines transport failure classification and guarded
failure persistence. It normally contains provider exceptions. An unexpected
escaped adapter error leaves the committed run recoverable; retry joins it.
Adapter implementations and legacy command bodies remain JavaScript; phase-3
unknown-JSON/runtime validation stays authoritative. This is not a claim that
the entire backend is now typed. Database time remains authoritative for
eligibility/fencing; application time evaluates the existing retry response
rule. Public DTO names intentionally match current API names.
Local fixtures do not establish live scheduler/provider acceptance.

No push, merge, deployment, remote migration, live setting/secret change,
production write or Telegram integration change was performed.
