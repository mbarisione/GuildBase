# Il Magazzino (MAGAZ)

Personal WoW Forever EU PvP guild app: [open MAGAZ](https://guildbase-api.personal-migration.workers.dev/app/).
The [public dashboard](https://mbarisione.github.io/GuildBase/) opens the personal Worker for account features.
Hosting is the personal Cloudflare Worker + D1 and GitHub Pages; no company or ChatGPT Sites infrastructure.

## Using the app

Sign in with **Connettiti a Battle.net**. Identity login and Forever character-ownership discovery are separate checks.
Only verified owned characters in the current guild roster can be used for writes. Choose one displayed character in
**Il mio piggì**. Existing `mainId` preferences are preserved and synchronized across devices; alts remain selectable.
The header account name opens **Esci**; account details also offer logout from all devices. No invite or organizer key is required.

All eight original hash routes remain supported:

| View | Route | Purpose |
| --- | --- | --- |
| Casa | `#home` | Displayed character and today's observed gains, Europe/Rome |
| Il mio piggì | `#characters` | Character choice, professions, equipment and observed progress |
| Cosa combiniamo | `#news` | Retained guild progress feed |
| I ragazzi | `#guild` | Current display/explicit player associations; read-only member details |
| Professioni | `#professions` | Primary/secondary skills, top three scores and accessible character names |
| Istanzie | `#dungeons` | Recommended ranges and effective automatic/manual completion filters |
| Quando? | `#calendar` | 14 rolling departures and role-based bookings |
| Smazzi | `#auction` | Forever EU PvP Alliance search and account-synchronized favorites |

Italian interface and official English game names (`en_US`), cream/dark themes, sticky mobile navigation,
and home-screen manifest. There is no offline cache of authenticated data. Missing values are never shown as zero.

## Current rules

Booking, metadata caching and session-expiry improvements are live. See the [4 December production release record](docs/pr16-production-release.md).

- **Proposals:** no per-account weekly limit. Slot uniqueness, role capacity, verified ownership, atomic guards and idempotent retries remain in D1.
- **Calendar:** 14 consecutive departures, every day at 21:00 and 23:00 Europe/Rome. Each expires exactly one hour
  after departure; its counterpart seven local calendar days later enters then, including across DST. Explicit joins
  to existing proposals remain possible during that grace hour when the role has capacity. New proposals require
  future departures. First proposer chooses the instance; this does not impose a dungeon duration.
- **Completion:** a positive count for a verified final encounter of that exact Forever instance, or a retained manual confirmation.
  Ten of 35 instances have verified encounter/statistic mappings. Missing statistics remain unknown.
  Explicit manual exclusion wins over subsequent scans until automatic detection is explicitly restored.
  Observation time is never presented as the date of a historical run.
- **Equipment icons:** shared item-ID media cache populated by the collector, verified Forever media URLs, compact fallback on failure.
  Opening character details makes no item metadata requests. Craftable item details, including available combat stats, are
  collected in the background and published in the static snapshot; tooltips make no requests.
- **Auction:** pinned Forever AH key 18 / Blizzard house 110, EU PvP Alliance. Integer copper per unit;
  display uses gold/silver/copper. Shared 15-minute checks preserve source timestamps and last valid quotes.

[Final release audit and coverage](docs/v1-release.md) records sources, unresolved mappings and acceptance evidence.
[v1.1 Telegram setup, recovery and Moon Nez findings](docs/v1.1-release.md) covers the disabled-by-default proposal notifications.
[v1.1.1 private-channel review and owner setup](docs/v1.1.1-telegram-channel.md) documents channel support and the audit handoff; it is not deployed.
[Battle.net implementation](docs/battlenet-accounts.md) covers sessions and secure setup.

## Local development and checks

Python 3.11+ and Node 24.12+ (native TypeScript and `node:sqlite`). From the repository root:

```powershell
python -m collector.collect
python scripts/build.py
python -m http.server 8080 --directory dist
```

Without configured Blizzard credentials the collector reports a blocker; it does not invent a roster.
Use `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` in the same shell for collection; never put values in Git or chat.
`python scripts/configure_battlenet.py` provides hidden local prompts for the Worker's login credentials.

The shared service lives in `backend/src` (TypeScript, feature modules under `backend/src/modules`). It has two entry points:
`backend/src/platform/workers/index.ts` (Cloudflare Workers + D1, what is deployed) and
`backend/src/platform/node/main.ts` (Node + SQLite, for local work and the Docker image).

```powershell
npm ci
Copy-Item .env.example .env   # optional: every variable is documented there; never commit real values
npm run dev                   # Node backend on http://127.0.0.1:8787 with SQLite in state/shared (restarts on changes)
npm run dev:worker            # the same code under `wrangler dev` with a local D1 (backend/wrangler.dev.jsonc)
```

`npm run dev` applies the migrations itself. `npm run dev:worker` applies them to the local D1 and serves whatever is in `dist/`
(run `python scripts/build.py` to fill it).

```powershell
python -m unittest discover -s tests -v
npm run typecheck             # tsc for the Node and the Workers entry points
npm run lint                  # ESLint (including the layer rules) and Prettier
npm test                      # backend unit tests, then the tests/*.test.mjs suites against the source
npm run build                 # backend/dist/worker (what `wrangler deploy` uploads) and backend/dist/node
npm run test:worker           # the same suites against the bundled Worker code
npm run smoke:node            # starts backend/dist/node the way the Docker image does and checks /healthz, /agenda, /propose, /app
node --test tests/dashboard.test.cjs tests/pages.test.cjs
python scripts/build.py
python scripts/validate_site.py
node tests/accounts-browser.cjs
```

`npm run smoke:docker` builds `backend/src/platform/node/Dockerfile`, runs the image with a throw-away volume and dummy
configuration, and runs the same HTTP checks (it needs a running Docker daemon). `npm run check:imports` verifies that
every test and script resolves its imports from `backend/src/testing/legacy`.

Browser checks require `playwright-core` through `NODE_PATH`, Edge and OpenSSL. They use isolated HTTPS, D1 and OAuth fixtures.
`node tests/published-shared.cjs` and `node tests/published-ui.cjs` are read-only production checks.
Fixtures never enter production data. Viewport/touch emulation does not replace a physical-phone check.

## Personal deployment

1. Keep `backend/wrangler.toml` local and ignored. Its model is `backend/wrangler.example.toml`.
   Verify the personal Cloudflare account with Wrangler; retain the existing Worker name, D1 ID, domain and OAuth callback.
   `main` must be `src/platform/workers/index.ts` (relative to the config file).
   **Migrating an existing local copy:** the old JavaScript backend (`backend/worker.mjs` and friends) no longer exists.
   If your untracked `backend/wrangler.toml` still says `main = "worker.mjs"`, deploying fails with
   `The entry-point file at "worker.mjs" was not found`. Change that one line to
   `main = "src/platform/workers/index.ts"`; nothing else in the file changes (the D1 schema and the bindings are the same,
   and the `[assets]` directory stays relative to the file). The same applies to a local `backend/wrangler.telegram-test.json`
   (`"main"`). Wrangler bundles the TypeScript itself, so there is no separate build step, but it resolves the
   dependencies from `node_modules`: run `npm ci` first.
2. Apply pending additive D1 migrations **before** deploying a Worker that reads them. Run a dry run first; it bundles the
   Worker exactly as the deploy does and uploads nothing:

```powershell
npm ci
npx.cmd --yes wrangler@4 deploy --dry-run --outdir "$env:TEMP\gb-dry" --config backend/wrangler.toml
npx.cmd --yes wrangler@4 d1 migrations list guildbase --remote --config backend/wrangler.toml
npx.cmd --yes wrangler@4 d1 migrations apply guildbase --remote --config backend/wrangler.toml
npx.cmd --yes wrangler@4 deploy --config backend/wrangler.toml
```

   Rollback is `wrangler rollback`: the schema did not change in the TypeScript rewrite.

3. Verify the Worker, merge the checked branch, then dispatch **Aggiorna tracker** on `main` in GitHub Actions.
   It restores comparison state, collects, retains diagnostics, validates the public bundle and publishes Pages.
   Pages uses GitHub Actions. Repository secrets: `BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET`.
   [Secret settings](https://github.com/mbarisione/GuildBase/settings/secrets/actions).
4. Check both the published `/GuildBase/` and normal authenticated `/app/` paths. Never publish state, credentials or D1 dumps.

Collection is scheduled hourly (`17 * * * *`), with overlapping runs serialized. Usable partial scans publish;
authentication failures, source outages and unusable output preserve the last working dashboard. State lives in the
`guildbase-state` artifact, expires after seven days and is replaced after successful recovery. Personal cloud observations expire after
23 days plus at most seven days in artifact storage; old observations and old artifact copies are actually removed.
Failed refreshes retain valid values and their original observation timestamps. Public events cover seven days.

D1 keeps accounts/preferences, sessions and transactional booking data separately. Group/proposal and Telegram outbox
history expires 30 days after scheduled departure (`starts_at`), not creation. Positive confirmations expire 30 days after
confirmation; audit and command records expire 30 days after creation. Negative completion corrections are user preferences, not re-dated
Blizzard observations; character-association deletion cascades them. Non-personal item/recipe/media definitions have a separate configurable 90-day maximum (83 days in cloud state plus seven in artifact storage); their successful refresh interval is 30 days. Personal learned recipes, equipment and character associations keep the original TTL.
If no publication succeeds for 30 days, disable Pages until refreshed: static hosting does not expire its files automatically.
The Worker cron also performs cleanup. See [current shared-service operations](docs/shared-service.md).

## Booking and metadata release

The cache policy, request audit, reproducible pre-release measurements and rollback are documented in
[Booking and metadata optimization](docs/booking-metadata-optimization.md). Production Telegram remains active on the existing private guild channel; this draft does not change delivery configuration.

The [production release record](docs/pr16-production-release.md) separates the first real scheduled run from manual publication checks. Scheduler activation is confirmed; regular hourly execution is still being observed.


## Blacklotunz contributions

Tooltips/profession filtering and JavaScript formatting are live through PR #18. See the [production release record](docs/pr18-production-release.md) for real enrichment counts, live checks and rollback.
See [contribution provenance, cache compatibility, measurements and rollback](docs/blacklotunz-integration.md).
Development formatting uses the committed lockfile: `npm ci`, `npm run lint`, and `npm run format`.
The formatter is development-only; its independent JavaScript quality workflow does not gate the hourly collector.


Candidate PR #20 data-loading map, coverage and measurements: [docs/pr20-data-loading.md](docs/pr20-data-loading.md). Production rollout remains separate.


### Cataloghi statici del candidato PR #20

Il checkpoint 2 acquisisce le definizioni Blizzard con un workflow di sviluppo
separato e limitato; la raccolta oraria resta invariata. Crescita usa partizioni per
professione e indici per intervallo, con identificatori API e spell distinti.
I riferimenti dungeon applicano una base Classic e correzioni Forever, conservando
copertura parziale, nomi mancanti e ambiti condivisi delle ali.

Inventario, dimensioni e limiti: [risultati checkpoint 2](docs/pr20-reference-results.md).
Riproduzione e provenienza: [implementazione](docs/pr20-reference-implementation.md).
Il candidato resta in bozza: build complete, verifica browser e distribuzione sono
riservate al checkpoint 3. Nessuna pubblicazione avviene dal workflow di acquisizione.


Offline reference archive follow-up (separate branch; no deployment):
[implementation, provenance, reuse and regeneration](docs/reference-archive-implementation.md),
[35-dungeon coverage](docs/reference-archive-coverage.md),
[machine-readable counts and sizes](docs/reference-archive-results.json).

Static metadata completion and browser evidence: [field coverage and remaining IDs](docs/static-metadata-completion.md).
