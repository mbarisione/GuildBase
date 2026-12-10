# Backend refactor, phase 1 ? local review baseline

Date: 2026-12-10. Base: `037426136a1b6100423add302b00301e40e143bf`.
Branch: `refactor/backend-config-phase1`.

## Release and worktree evidence

The existing local release record `artifacts/post-release-final/release-report.json`
identifies this source and Worker `6c4a02b4-292c-4a01-a678-da4732eec81b`,
catalog `bf29b40e7ab0`, production publication run `48198550323`.
This is the last recorded production revision, not a new live-server inspection.
The starting worktree was clean. No applicable AGENTS.md existed in the repo,
backend/tests/scripts directories or its filesystem ancestors. Other worktrees
and contributor/hotfix branches were left untouched.

## Baseline and verification

Tested with Node v24.19.0, matching the existing CI Node 24 major.
The baseline ran every `tests/*.test.mjs` plus `tests/collection-ui.test.cjs`
through `node --test` with explicit filenames: 132 passed, zero failures.
The covered contracts include OAuth identity/state/callback/session expiry,
guild ownership, CSRF, booking idempotency and concurrent reservations,
manual collection/joining/scheduled claims/publication/fencing, Telegram
outbox/recovery/permissions/channel updates, and auction/cache isolation.
All upstream interactions use existing fixtures/mocks and local SQLite adapters.
No live login, actual scheduler, remote database or Telegram acceptance was run.

The existing private root package and tracked lockfile are reused; no workspace,
new dependency or lockfile version change was necessary. Runtime entry points,
all deployment workflows and configuration files remain unchanged.

| Command | Result |
| --- | --- |
| `npm.cmd ci --ignore-scripts --no-audit --no-fund` | Clean lockfile install succeeded; one existing development dependency |
| `node --test tests/config.test.mjs tests/test-snapshot.test.mjs` | 9 passed |
| `npm.cmd run check:backend` | Backend formatting, source tests, generated Worker build and bundle tests passed |
| Source tests within that command | 140 passed, zero failures |
| Generated Worker tests within that command | 140 passed, zero failures |
| `git diff --check` | Passed |

`test:backend` runs source fixtures. `build:backend` retains
`backend/dist/server/index.js`. `test:backend:bundle` builds and sets the existing
GUILDBASE_WORKER_MODULE override for the same suite. The runner resolves paths
from its own location and works on Windows/Linux. Build output and raw local
logs under `artifacts/backend-config-phase1` are ignored, not committed.

Eight new configuration regressions cover defaults, exact flag semantics,
scoped bindings/secret separation, incomplete/disabled integrations, channel
validation, isolated announcement URLs, safe error messages, Node aliases,
consumed-field inventory and absent isolated roster opt-in. The last case
counts upstream calls rather than accepting a fallback after an unwanted call.
No pre-existing test failure was found.

## Configuration inventory and behavior

`backend/config.mjs` projects immutable per-service settings. DB/ASSETS and test
hooks retain reference identity; raw deployment objects are never mutated or
cached, so changed bindings/settings are re-read at the next entry point.
The Worker HTTP/scheduled entry points and Node local/admin entry points parse
settings there; account, auction, collection and Telegram boundaries receive
scoped settings. SQL, transactions, cryptography and provider request logic are
unchanged. The existing standalone build incorporates this same module.

| Names | Consumer / preserved default and validation |
| --- | --- |
| `DB`, `ASSETS` | D1 prepare/batch and assets.fetch shape validation when supplied; not required for unrelated public static/service paths |
| `ALLOWED_ORIGINS` | Comma-separated, trimmed; default https://mbarisione.github.io; same-origin requests remain permitted |
| `ROSTER_URL` | Effective default https://mbarisione.github.io/GuildBase/data/site.json through rosterURL(); absence remains distinguishable from explicit remote opt-in in isolated mode |
| `CATALOG_URL` | Default https://mbarisione.github.io/GuildBase/data/dungeons.json |
| `APP_URL` | Existing Telegram production /app/ fallback; explicit isolated origin required. Collection OIDC still requires the configured app origin |
| `BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET`, `BNET_TOKEN_KEY` | Account readiness requires nonempty client credentials and the existing 64 lowercase-hex encryption key; sessions remain server-side |
| `ORGANIZERS_ENABLED`, `ORGANIZER_KEY`, `LEGACY_AUTH_ENABLED` | Exact-string flags remain off unless equal to "true"; existing organizer/legacy authorization rules unchanged |
| `COLLECTION_ENABLED`, `COLLECTION_REF`, `GITHUB_COLLECTION_TOKEN` | Exact enable flag; branch default main; dispatch credential still required only for dispatch, not unrelated routes |
| `GUILDBASE_ENV`, `ISOLATED_GAME_DATA` | Only exact test environment activates isolated behavior; game-data flag retains exact-string semantics |
| `TELEGRAM_ENABLED`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_CHAT_TYPE` | Existing exact flag, token pattern, negative numeric chat ID, group/supergroup/channel acceptance; incomplete/disabled integration remains disabled |

Defaulted non-secret text/URL fields and supplied binding shapes are checked;
errors contain field names, never supplied values. Feature readiness and
Telegram destination checks are centralized without globally requiring
credentials for disabled integrations. Flags deliberately do not accept
boolean true, uppercase TRUE or numeric/truthy substitutes.

Test-only seams retained:
`TEST_BNET_FETCH`, `TEST_ROSTER`, `TEST_APP_URL`, `TEST_CATALOG`,
`TEST_GAME_FETCH`, `TEST_TELEGRAM_FETCH`, `TEST_COLLECTION_FETCH`,
`TEST_COLLECTION_KEYS`, `TEST_AUCTION_FETCH`.
No real credentials occur in fixtures or in this inventory.

Node aliases retain their existing contract:
`GUILDBASE_ORGANIZER_KEY` maps to ORGANIZER_KEY (local server minimum 32 chars),
`GUILDBASE_ALLOWED_ORIGINS`, `GUILDBASE_ROSTER_URL`,
`GUILDBASE_CATALOG_URL` retain localhost:8080 defaults. Admin uses
`GUILDBASE_API_URL` plus `GUILDBASE_ORGANIZER_KEY` and keeps its HTTPS/localhost
policy. No local server or admin command was started during this work.
Immutable auction market/provider constants stay in auction-config.mjs;
Blizzard protocol/namespace constants and Python collector configuration are
outside this environment-binding refactor.

## Gaps for a later review (not implemented)

- Existing collection tests import Collection directly even in bundle mode;
  the request/config integration cases and other Worker suites exercise the
  actual generated entry point, but not every exported helper through it.
- Real browser OAuth, Cloudflare scheduling and Telegram delivery are outside
  this local regression baseline; mocks establish compatibility, not live proof.
- APP_URL deliberately has different absence semantics for collection and
  Telegram. Deployment/operator readiness diagnostics could make incomplete
  enabled integrations more visible without leaking secrets; none were added.
- Unknown GUILDBASE_ENV values still take the non-test path. Strict deployment
  enums and protocol/origin allowlists require a separate compatibility review.
- The local Node server still forwards its historical subset of environment
  fields, not every Worker collection/feature setting. Broadening that mapping
  would change local runtime behavior and is deferred.
- Python collectors/operator tools and Wrangler-target parsing remain separate;
  their configuration, credentials, schedules and migrations were not changed.

No push, merge, deployment, remote migration, remote setting/secret change or
Telegram message was performed. JWT replacement, TypeScript, architectural
restructuring and query optimization are explicitly out of scope.
