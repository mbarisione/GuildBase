# Backend refactor release / PR #25

Integrated released main dbf76236e42029a337f66353eeb364cca265c419 without
rebasing or replacing Blacklotunz's PR #24 / #26 history. The local direct-build
commit 8429abf is included. No React or hosting migration is part of this release.

## Production behavior retained

A deterministic source comparison verified finish, status, snapshotResponse,
cleanup, publishedVersion and create against main: identical function bodies.
This retains atomic rollback fences, duplicate finish, consistent body/ETag
reads, fast 304/legacy behavior, hourly cleanup, RETURNING and safe diagnostics.
The workflow confirmation script is unchanged from main, including bounded
confirmation-only retries. No schema, schedule, Telegram or booking policy changes.

The typed collection port adds expireAndRead so the workflow start/join use case
retains main's single batched expiry/read without platform dependencies in the
application module. Manual requests keep their atomic create/join/dispatch rules.

## Build and runtime

Node 24 runs backend/build.mjs as a development/build tool. esbuild starts at
backend/worker.mjs and follows real JS/MTS/JOSE imports; no stripping, rewriting,
synthetic assembly source, hand-maintained module list or runtime compiler.

Cloudflare workerd executes backend/dist/server/index.js, not Node or a browser
page. ESM + ES2022 target workerd's Web API/Web Crypto environment. The browser
platform setting chooses web-compatible dependency exports and rejects Node
built-ins; it does not mean the Worker is a frontend bundle. No Node runtime
compatibility flag, shim or paid runtime is required.

Keep one self-contained output, no unresolved imports, required fetch/scheduled/
handle/cleanup exports, legal comments and the explicit JOSE MIT notice. The
existing Web-API-only VM test runs the actual artifact with no process, Buffer
or require. Actual isolated Worker deployment and a real GitHub OIDC callback
remain release gates, not substitutes for the local VM tests.

## Verification

Run npm ci, npm run check:backend, static build/public-path validation and CI.
The complete retained #24/#26 publication regressions now also execute through
the generated Worker, alongside JOSE valid/rejected callbacks, start/join,
CSRF/membership and booking regressions. Real test/production collection evidence,
version IDs and rollback metadata are recorded in the release handoff.

## Confirmed runtime correction during release acceptance (14 December)

Production run 49223127653 collected/published successfully but exhausted finish
confirmation with pages_fetch_failed. The active Worker used compatibility_date
2026-11-30 without fetch_redirect_error. Cloudflare documents that redirect:error
is rejected before network access on that runtime. The Pages URL itself returned
200 without a redirect, so delayed Pages visibility was not the cause here.

The candidate now uses redirect:manual and rejects every non-OK result, including
redirects, without following Location. This preserves fail-closed behavior and
requires no flag/date/configuration change. Focused source/generated tests model
the deployed compatibility restriction and a hostile redirect. This is the one
intentional production-verification change beyond the unchanged main functions
listed above. See https://developers.cloudflare.com/workers/runtime-apis/request/#redirect-handling.

The documented production rollback to Worker
6c4a02b4-292c-4a01-a678-da4732eec81b was initiated before promotion. Its outcome is
recorded in ignored artifacts/release-pr25/production-recovery.json; no database
migration/reset or Telegram change is involved.
