# Backend TypeScript rewrite — plan (v2)

Status: approved for implementation after Opus review round 1. Branch: `backend-typescript-rewrite`.
Source of truth for behaviour: the `.mjs` code on `main` at `0374261`. When this plan and the code disagree, the code wins
and the plan is corrected.

## 1. Goal and decisions

Rewrite `backend/` (about 3,600 lines of untyped Worker modules) as a TypeScript application with a host-agnostic core,
clean architecture and a fast local developer loop, without changing observable behaviour.

| # | Decision |
| --- | --- |
| D1 | Host-agnostic core with two adapters: **Cloudflare Workers + D1 (production)** and **Node + SQLite in Docker** (supported, not deployed) |
| D2 | Production stays on Workers + D1: no data migration; OAuth callback, OIDC audience, Telegram and admin scripts unchanged |
| D3 | **Atomic-batch** transaction model: writes are a statement list committed by one `batch()`; guards abort via `_checks CHECK(ok=1)` |
| D4 | **Strict parity** of the HTTP contract (routes, status codes, JSON, headers, cookies, Italian messages). Schema: **new tables only**, never new columns on existing tables (code and tests use positional `INSERT … VALUES`) |
| D5 | **Legacy invite / organizer-key login is deleted** (§2.3). `/account/link-legacy` is **kept**: it is a live, Battle.net-authenticated migration bridge |
| D6 | Raw parameterised SQL in repositories, explicit row types, D1-shaped `SqlDatabase` port, typed `AtomicCommand` |
| D7 | Feature-first modules with thin `domain / application / infrastructure / http` layers; enforced dependency direction |
| D8 | `node:test` everywhere; Node native TypeScript (type stripping, stable since v24.12 / v25.2) |
| D9 | Big-bang delivery: one branch, one PR, one deploy; phased commits, each green. Rollback: `wrangler rollback` (schema unchanged) |
| D10 | No HTTP framework in the core (plain `ModuleRouter` functions; `@hono/node-server` only as the Node HTTP adapter), Zod 4, hand-written composition root, esbuild; **`node:sqlite`** for the Node adapter (same driver the tests use today) |

Non-goals: API or schema redesign; frontend changes; Python tooling changes (except §2.3); deploying the Docker image.

Hard constraints for every phase:

- **Per-request query count must not increase.** D1 allows 50 queries per invocation on the Free plan, 1,000 on Paid.
- Config and dependencies are **built per request** from the bindings (§3.5); nothing is cached against the `env` object.
- Every existing Italian message is copied verbatim (watch the mixed `’` and `'`, e.g. `account.mjs:370` vs `worker.mjs:536`).

## 2. Contract (frozen)

### 2.1 Request pipeline (`worker.mjs` `handle`, in this exact order)

1. Compute CORS headers: they are set only if `Origin` is in `ALLOWED_ORIGINS` (default `https://mbarisione.github.io`) or matches the request's own origin.
2. If an `Origin` header is present, not in the allowlist and not same-origin → 403 "Origine non autorizzata." This also applies to `/app`.
3. `OPTIONS` → 204 with the CORS headers.
4. `/app` → 303 to `/app/`. `GET /app/*` → publication (§2.2). No DB is needed for this.
5. No `DB` binding → 503 "Servizio condiviso non configurato."
6. `Collection.route`, which has its own catch, error format and fallback message, and runs **before** cleanup.
7. `cleanup(env, now)` (the shared tables, then the accounts, collection, auction and telegram cleanups, in sequence). A failure gives 503 for the whole request.
8. `Accounts.route` → `Auction.route` → booking routes (`path` with the trailing slash stripped).
9. Errors are `{"error": message}` with `status`, or 503 "Servizio condiviso temporaneamente non disponibile.", with `no-store`, `nosniff`, charset **and the CORS headers**. Successful account, auction and collection responses do **not** carry CORS headers; booking responses do.

Workers `fetch`: after a successful POST, if Telegram is configured, `ctx.waitUntil(Telegram.drain(env))`.
`scheduled`: cron `* * * * *` runs the Telegram drain; **any other cron** runs `cleanup`. Errors are swallowed.

### 2.2 Routes

| Module | Routes | Notes |
| --- | --- | --- |
| publication | `GET /app/*`: allowlisted assets, `/app/service.json` (ETag/304), `/app/data/{site,dashboard,players,dungeons}.json`, `craftables.<12 hex>.json`, `reference/*` | `gameResponse` snapshot / isolated / fallback logic; per-path `Cache-Control`, `Referrer-Policy`, `X-Frame-Options` |
| collection | `POST /collection/refresh` (202), `GET /collection/status`, `POST /collection/pipeline/{claim,finish}` | GitHub OIDC (module-level JWKS cache); body limit 5,500,000 → 413; invalid JSON → 503; own error envelope (no charset, no `nosniff`, no CORS) |
| accounts | `GET /auth/{status,login,entry,battlenet/callback}`; `POST /auth/logout`; `GET /account/{session,me,admin/accounts}`; `POST /account/{logout-all,preferences,bootstrap-organizer,link-legacy,admin/roles,admin/revoke-sessions}` | 8,192 chars → **400** (its catch swallows the 413); origin check message "Apri il tuo account…"; `Referrer-Policy` on successes and redirects only (errors use the main envelope); `__Host-` cookies; `CF-Connecting-IP` login rate limit |
| auction | `GET /auction/{search,quotes,favorites,history/:id,icon/:id}`; `POST /auction/favorites`; `/auction/watches` → 410 | origin message "Apri Asta sul dominio personale MAGAZ."; favorites body 1,024 → 400; errors use the main envelope (§2.1 step 9) |
| booking | `GET /agenda`, `/proposals/:id`, `/me`; `POST /maintenance`, `/propose`, `/reserve`, `/leave`, `/cancel`, `/change-dungeon`, `/edit-proposal`, `/enrollment`, `/suggested-time`, `/completion`; organizer role: `GET /admin/{participants,roster}`, `POST /admin/correct` | body 8,192 UTF-16 chars → 413; "Ruolo organizzatore richiesto."; `GET /organizer` → 303 `/app/#account` (always, after D5) |

**Background tasks** (port `BackgroundTasks`, which can be *unavailable*): Telegram drain after a POST; collection dispatch
(`collection.mjs:159-161`, runs inline when there is no `ctx`); auction stale-history refresh (`auction.mjs:478-487`, skipped when there is no `ctx`).

**Time sources (three, never merged):** the per-request `now` argument, `Date.now()` (roster freshness, JWT checks,
retry and budget deadlines), and SQL `strftime('now')` (Telegram and collection leases; the test fixture clock overrides it).

**Bindings and config:** `DB`, `ASSETS`, `ALLOWED_ORIGINS`, `APP_URL`, `ROSTER_URL`, `CATALOG_URL`, `GUILDBASE_ENV`,
`ISOLATED_GAME_DATA`, `ORGANIZER_KEY` (bootstrap only), `ORGANIZERS_ENABLED`, `BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET`,
`BNET_TOKEN_KEY`, `TELEGRAM_ENABLED`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_CHAT_TYPE`, `COLLECTION_ENABLED`,
`COLLECTION_REF`, `GITHUB_COLLECTION_TOKEN`, `TEST_ROSTER`, `TEST_CATALOG`, `TEST_APP_URL` (these last three are real deployed vars
on the isolated acceptance Worker). The test-only hooks `TEST_*_FETCH` and `TEST_COLLECTION_KEYS` become injected ports (§3.5).
Request headers: `Origin`, `Cookie`, `X-GuildBase-CSRF`, `CF-Connecting-IP`, `If-None-Match`, `If-Modified-Since`, `Authorization` (collection OIDC).
Node-only additions: `PUBLIC_ORIGIN` (behind a TLS proxy) and `TRUSTED_CLIENT_IP_HEADER`.

### 2.3 Removed (D5)

- The legacy branch of `authorize()` in `worker.mjs` (invite and organizer-key Bearer), `LEGACY_AUTH_ENABLED`, `organizer.mjs`, `admin.mjs`, `scripts/organizer-key.ps1`, and the organizer key in `npm run start:devbackend`.
- `POST /admin/{participants,rotate,characters,revoke}`. Signed-out callers still get 401 and non-organizers still get 403; only an account organizer sees a change, now 404 "Operazione non trovata." instead of 403.
- Ownership assertions change from 409 to 403 where a session user acts on a character they don't own. `assertOwned` runs before the batch (`worker.mjs:442`), which is what production already does; the legacy fixtures used to reach the batch guard instead. Affected: `shared.test.mjs`, the tests "local preferences do not grant ownership" and the completion corrections.
- The only coverage of `/admin/correct` was in the deleted `/admin/rotate` test. Phase 0.5 adds an organizer-session test (`ORGANIZERS_ENABLED` plus an `account_roles` row).
- Session fixtures are seeded from each suite's fixed `NOW`, not the real clock: sessions expire after 60 days or more, and user 0 owns both `'0'` and `'alt0'`. No `ownership_status` or `account_tokens` rows are seeded, so `refreshOwnership` returns early with no network call (`account.mjs:317-325`).
- `scripts/test_isolated_cloud.py`: remove the participant-provisioning step (`ORGANIZER_KEY` secret, `/admin/participants`).
- Tests asserting legacy behaviour are deleted: the organizer-key tests and the `/admin/rotate` test in `shared.test.mjs`. The `link-legacy` test in `accounts.test.mjs` **stays**.
- Kept: `participants.token_hash` (written with a random value for new accounts, read by `link-legacy`) and `ORGANIZER_KEY` (bootstrap).

## 3. Target architecture

```
backend/
  package.json  tsconfig.json  eslint.config.js
  migrations/                      unchanged SQL
  src/
    app.ts                         createApp(deps): the §2.1 pipeline; mounts module routers in order
    composition.ts                 the composition root: core deps per request, then create<M>Module() in dependency order
    deps.ts                        types only: AppDeps, core ports, module APIs
    bridges/                       Phase 1–2 only: coreFromLegacyEnv, legacy-accounts.ts, legacy-slots.ts (the one place the
                                   modules' legacy-slot.ts providers are registered into backend/legacy-registry.mjs)
    shared/
      domain/                      AppError(status, message), constants (DAY), small pure helpers
      application/                 ports: SqlDatabase, AtomicCommand, HttpClient, AssetStore, BackgroundTasks
      infrastructure/              atomicCommand() implementation, web-crypto helpers (sha256Hex, randomToken, canonicalJson)
      http/                        json(), cors(), body readers with per-route limits, error envelopes
      config.ts                    Zod schema: bindings → typed Config (per request)
    modules/<name>/
      module.ts                    create<M>Module(core, apis) → { api }: the only file that wires the module's layers
      domain/                      pure rules: no I/O, no Request, no SQL
      application/                 use cases; public.ts = the only cross-module entry point
      infrastructure/              SQL repositories, upstream clients
      http/                        router.ts (createXRouter → ModuleRouter), schemas.ts (Zod), messages.ts
      *.test.ts                    unit tests next to the code
      (modules: calendar [domain only], accounts, booking, auction, telegram, collection, publication, maintenance)
    platform/
      workers/index.ts             fetch + scheduled; D1 is the SqlDatabase as-is; ASSETS; waitUntil
      node/main.ts                 @hono/node-server, graceful shutdown, node:sqlite SqlDatabase (D1-limit enforcing),
                                   migration runner, scheduler (same two crons), filesystem AssetStore, Dockerfile
    testing/
      fakes.ts                     fake HttpClient keyed by caller, fake BackgroundTasks, createTestDeps()
      legacy/                      test-only facades with the old env-shaped signatures (§5)
```

### 3.1 Conventions (so parallel agents converge)

- **Errors:** throw `AppError(status, message)` for every expected failure. Each module's HTTP layer renders its own envelope (§2.1 step 9 or the collection variant). There is no Result type, except `AtomicCommand.commit()`.
- **Messages:** every user-facing string lives in `modules/<m>/http/messages.ts` (or `domain/messages.ts` if a rule throws it), copied verbatim; a string used by more than one module lives in `shared/domain/messages.ts`. A unit test asserts that each old string still appears in the new source.
- **Use cases:** `async function proposeGroup(deps: BookingDeps, input: ProposeInput, now: Date): Promise<…>`. Plain functions, dependencies first, no classes unless they hold state (the JWKS cache).
- **Repositories:** `createXRepository(db: SqlDatabase)` returns an object of named query functions with explicit row types. SQL strings stay byte-equivalent to the old code where possible.
- **Public API file:** `modules/<m>/application/public.ts`. Nothing else may be imported across modules.
- **Naming:** files in `kebab-case.ts`, exported types in `PascalCase`, no default exports, `.ts` extensions in every relative import.
- **Routing:** every module exports `createXRouter(deps): ModuleRouter`, where `type ModuleRouter = (request: Request, ctx: RequestContext) => Promise<Response | null>` and `null` means "not mine, continue". Booking is terminal: `BookingApi.route` returns `Promise<Response>` because it
authorizes (401) before its 405/413/400/404 checks (`worker.mjs:327-397`), so `app.ts` has no 404 fallback. Inside a module, use the small typed route table in `shared/http/routes.ts` (method plus exact path or RegExp, mapped to a handler). `app.ts` is the §2.1 pipeline as a plain function `(request, ctx) => Promise<Response>`. There is no HTTP framework in the core: Hono's routing, automatic HEAD-for-GET, notFound and onError defaults would each need overriding for parity. Booking strips the trailing slash; the other modules don't. Accounts owns `/account/*` plus its five exact `/auth/*` routes; any other `/auth/*` path, or a wrong method on those five, falls through to booking (401).

### 3.2 Layer rules (custom ESLint rule with per-layer allow-lists, `scripts/lint/import-policy.ts`, plus `architecture.test.ts`)

- Node built-ins must use the `node:` prefix and are allowed only in `platform/**`, `testing/**` and test files. Dynamic `import()` follows the same rules as static imports and needs a string literal.
- `src/*.ts` root files import only what they compose: `app.ts` imports `shared/*` and `deps.ts`; `deps.ts` imports `shared/application` and the modules' `application/public.ts`; `composition.ts` imports `shared/application`, `deps.ts`, every `modules/*/module.ts` and `bridges/legacy-slots.ts`. Root files are importable only by `platform/**` (and by each other as above).
- `bridges/**` (Phase 1–2 only) may import `shared/*`, other bridges, `modules/*/module.ts`, `modules/*/application/public.ts` and old `.mjs` files. Only composition (`legacy-slots.ts`) imports the bridges, plus the two files below.
- A module's `infrastructure/legacy-bridge.ts` and `infrastructure/legacy-slot.ts` are the only module files that may import old `.mjs` files, `bridges/legacy-env.ts` and `bridges/legacy-accounts.ts`. A module reaches the registry only through its `legacy-slot.ts`, which `module.ts` re-exports (`module.ts` may import its own layers); `bridges/legacy-slots.ts` imports it from `module.ts`.
- `modules/<m>/module.ts` may import its own module's layers, other modules' `application/public.ts` and `shared/*`.
- `domain` imports only `domain`. `application` imports `domain`, `shared/domain` and `shared/application`. `infrastructure` and `http` may import `application`.
- Other modules are imported only through `modules/*/application/public.ts`.
- Only `platform/**` may import `cloudflare:*` and `@hono/node-server`.
- `src/**` may never import `src/testing/**`; `testing/**` and test files may import anything.

### 3.3 Cross-module APIs (from actual calls in the `.mjs` code)

| API | Provider | Consumers |
| --- | --- | --- |
| `session`, `authorize(request, now, admin)`, `csrf(request, actor)`, `refreshOwnership`, `owned`, `assertOwned`, `me` | accounts | booking, auction (`auction.mjs:458-460`), collection (`collection.mjs:388-389`) |
| `snapshotResponse(name, headers)`, `publishedVersion()` | collection | publication |
| `gameResponse(name, url, ttl, headers)`, `roster()`, `validateDungeon()` | publication | booking only |
| `enqueue(cmd, actor, body, path, now)`, `enqueueWithdrawal(cmd, …)`, `readProposal(id)`, `status(p, now)`, `drain()`, `configured()` | telegram | booking, platform |
| `cleanup(now)` | accounts, collection, auction, telegram | maintenance |

Wiring in `module.ts` (frozen; every row was checked against the `Accounts.`, `Telegram.`, `Collection.` and `Auction.` calls in the old files):

| `create<M>Module(core, apis)` | `apis` | Members called |
| --- | --- | --- |
| accounts, telegram | none | none |
| collection | accounts | `authorize`, `owned` (`collection.mjs:388-389`, no `now`) |
| publication | collection | `snapshotResponse`, `publishedVersion` |
| auction | accounts | `authorize`, `refreshOwnership`, `owned` (`auction.mjs:458-460`) |
| booking | accounts, publication, telegram | `session`, `csrf`, `refreshOwnership`, `owned`, `assertOwned`, `me`; `gameResponse`, `roster`, `validateDungeon`; `enqueue`, `enqueueWithdrawal`, `readProposal`, `status` |
| maintenance | accounts, auction, collection, telegram | `cleanup` of each |

`composition.ts` builds them in this order: accounts, telegram, collection, publication, auction, booking, maintenance. `platform` and `app.ts` additionally use `telegram.configured` and `telegram.drain`.

Origin checks and organizer-role checks stay inside each module with their exact messages. Booking's order is
session → origin → organizer role → CSRF (`worker.mjs:163-169`); a combined helper would change which 403 a request gets. Accounts and Telegram keep
their own roster readers (`account.mjs:122-145`, `telegram.mjs:206-228`); their behaviour differs from booking's on purpose.

### 3.4 AtomicCommand

It encapsulates `applyCommand` (`worker.mjs:191-235`) exactly:

- The request id must match `^[-a-zA-Z0-9_]{8,100}$`. `bodyHash = sha256(canonical([path, body]))`, where `canonical` sorts object keys with `localeCompare`. The hash is computed **after** `body.slot` has been resolved (`worker.mjs:547-565`).
- On replay: the same hash returns success without writes; a different hash gives 409 "Identificatore già usato…".
- Statement order: the body-hash check guard, then module statements in call order, then `Telegram.enqueue`, then the `commands` insert, then `DELETE FROM _checks`. Inside `/leave`, `enqueueWithdrawal` comes before the reservation delete, and the audit insert is the last module statement. `Telegram.enqueue` only emits for its group-change paths, not `/completion`.
- `$ONCE` expansion and its two trailing binds are applied by `mutate`; `guard` appends the `WHERE $ONCE` form.
- A batch failure gives `conflict`, which booking maps to 409 with the existing message.
- Unit tests compare the generated statements and hashes against the old `applyCommand` for recorded fixtures. Hashes must match: `commands` rows live 30 days, so a hash change would make in-flight retries fail with 409 after deploy.

### 3.5 Per-request composition and test seams

- `platform/workers` builds `Config` and `AppDeps` on every `fetch` and `scheduled` call from `env` and `ctx`. Every binding is optional. A missing `DB` is detected at §2.1 step 5, after static assets and `OPTIONS`.
- The `HttpClient` port is **keyed by caller**, not by host: `battlenet`, `game` (booking, via `TEST_GAME_FETCH`), `collection` (via `TEST_COLLECTION_FETCH`), `auction`, `telegram`, `accountsRoster` (plain fetch today).
- GitHub signing keys come from a separate `JwksSource` port. In production it fetches and keeps the module-level one-hour cache (`keyCache`). The test fake (`TEST_COLLECTION_KEYS`) returns keys directly and **bypasses the cache**, as today (`collection.mjs:42-53`).
- Facades pass the `env.DB` object they're given at call time. `loading-cache.test.mjs` replaces `env.DB.batch` partway through.
- `node:sqlite` `SqlDatabase` (port of `local-db.mjs`) enforces D1 limits: 100 bound parameters, 100 KB per statement, and no `BEGIN`/`SAVEPOINT` in statements. It also keeps D1 semantics: `.first()` returns `null` when there are no rows, `meta.changes`, RETURNING works inside `batch`, and raw constraint error messages pass through (`telegram.mjs:157-167` reads them). Binding `undefined` or objects throws, as on D1.

## 4. Developer experience

| Command | Does |
| --- | --- |
| `npm run dev` | Node backend with `node --watch`, SQLite in `state/shared/`, migrations applied automatically, `.env` loaded, dev secrets generated if missing, effective config printed (redacted) |
| `npm run dev:worker` | `wrangler dev` with local D1 |
| `npm test` | unit tests plus the parity suites against the source |
| `npm run test:worker` | parity suites against the esbuild Worker test bundle |
| `npm run typecheck` / `lint` / `format` | `tsc --noEmit` (strict, `noUncheckedIndexedAccess`), ESLint, Prettier (globs include `.ts`) |
| `npm run build` | Worker and Node bundles; `wrangler deploy --dry-run --outdir` to check the real deploy artifact |
| `npm run db:migrate` | apply migrations to the Node SQLite file |

`backend/package.json` is an npm workspace with `"type": "module"`. tsconfig settings: `erasableSyntaxOnly`, `verbatimModuleSyntax`,
`allowImportingTsExtensions`, `noEmit`, no `paths`. `.env.example` documents every variable.

## 5. Testing

1. **Unit** (`src/**/*.test.ts`): calendar DST boundaries, seat allocation, proposal status, money, `AtomicCommand` statements and hashes, the D1-limit enforcement, and the message inventory.
2. **Parity** (`tests/*.test.mjs`): imports repointed from `../backend/*.mjs` to `../backend/src/testing/legacy/*.ts`. Scenarios and assertions are unchanged after Phase 0.5. The browser journeys (`tests/*.cjs`, `scripts/*.cjs`) are repointed the same way, and a script checks that every import resolves.
3. **Bundle:** CI runs the parity suites against a test bundle (`testing/legacy/worker.ts` built by esbuild with the Workers settings). The production artifact is checked separately with `wrangler deploy --dry-run`.

Facade surface the suites use:

| Facade | Members |
| --- | --- |
| `worker` | `handle`, `cleanup`, default `{ fetch, scheduled }` |
| `Accounts` | `cleanup`, `currentRoster`, `discover`, `owned`, `sealed`, `session` |
| `Auction` | `house`, `quote`, `history`, `historyPoints`, `prices` (`checkWatches` stays **absent**) |
| `Collection` | `claim`, `cleanup`, `finish`, `pipelineIdentity`, `publishedVersion`, `requestRefresh`, `route`, `snapshotResponse`, `status` |
| `Telegram` | `cleanup`, `drain`, `message`, `readProposal`, `status` (`drainAuctionAlerts` stays **absent**) |
| values | `MARKET`, `agendaSlots`, `agendaDays`, `romeStart`, `localDB(filename?, { clock })` |

Baseline on `main`: 128/128 tests pass. It is re-measured after Phase 0.5.

## 6. Phases

Implementation agents use Sonnet 5.5. After every phase an Opus 5.5 reviewer reviews the diff, and valuable feedback is
addressed before the phase commit. Every phase commit passes typecheck, lint, the unit tests and **all** parity suites.

**Phase 0.5 — prepare on the old JavaScript** (one agent, no TypeScript yet):
1. Delete the legacy login (§2.3) from `worker.mjs` and `account.mjs`; keep `link-legacy`.
2. Add `tests/support/session.mjs`. It seeds accounts, sessions and ownership proofs the way `auction.test.mjs:15` does, and returns `{ cookie, csrf }`. Rewrite the setup of `shared`, `day-proposals` and `telegram` to use it: same-origin `Origin`, CSRF header, cookie. Delete the legacy-only tests.
3. Extract the inline sections of `worker.mjs` into exported `publicationRoute(request, env)` and `bookingRoute(request, env, now)`, and have `handle()` compose them. Mechanical, with no behaviour change.
4. Trim `test_isolated_cloud.py`, `start:devbackend` and `organizer-key.ps1`. Re-baseline the test count.

Phase 0.5 result (committed): 125/125 tests against the bundle, 128/128 unbundled, 88/88 Python. Also deleted:
`tests/shared-browser.cjs` and `tests/personal-organizer-browser.cjs` (they only tested legacy login), and
`test_isolated_cloud.py` now stops after its guardrails. Items for the TypeScript port:
- Don't port the non-account branches of `bookingRoute`. `authorize` now always returns an account actor, so the checks
  `actor.account_id ? … : …` and the `/me` fallback are dead code.
- The database ownership guard in `reservation()` is now a second line of defence behind `assertOwned`, and no
  parity test reaches it. Cover it with a unit test of the booking `AtomicCommand` statements.
- Add a `seedSession(db, accountId)` test helper so "idempotent across devices" can use two real sessions.
- Leave `web/app.js` Bearer and legacy UI branches alone. They are unreachable and belong to a later frontend pass.

**Phase 1 — foundation and bridges** (one agent): tooling, `shared/*`, ports, `AtomicCommand` with tests, config,
both platform adapters, `app.ts` implementing the §2.1 pipeline, `modules/calendar` (fully ported), the facades and
`testing/fakes.ts`. Each other module is a **bridge**: its `public.ts` and router delegate to the old `.mjs` functions,
passing an env-shaped object built from deps. That object carries the caller's exact `DB` object, with no proxy around it.
The old modules import each other directly. For example, `auction.mjs` calls the old `Accounts.authorize`, so a ported
provider would otherwise only be exercised by its own routes. Phase 1 therefore adds `backend/legacy-registry.mjs`:
mutable slots for `Accounts`, `Telegram` and `Collection`, which `auction.mjs`, `collection.mjs` and `worker.mjs` read
instead of importing those modules directly. When a module is ported, the composition root fills its slot with an
adapter over the new module that keeps the old `env`-style signature. Every remaining old consumer then exercises the new
provider immediately. The slots hold stateless functions, so one process-wide object is safe.
Acceptance: every parity suite is green through the new entry points (`testing/legacy`, `platform/workers`),
`npm run dev` and `npm run dev:worker` boot, and the old `.mjs` code is reached only through bridges and the registry.

Phase 1 result: the reviewed foundation adds `module.ts` per module, `bridges/legacy-slots.ts`, a precise
`PublicationApi`/`AccountsApi`, frozen query-count golden data (per module in `testing/golden/query-count/`; the live old
handle cannot be the oracle once registry slots are filled), lazy collection signing keys, and Node start that fails
fast on missing secrets for explicitly enabled features (except `GITHUB_COLLECTION_TOKEN`: collection without it serves
published results, as today, with a startup warning). TypeScript is 6.0.x because `typescript-eslint` 8.x declares
`typescript >=4.8.4 <6.1.0`.

Rules every Phase 2 agent follows (from the Phase 1 review):
- Hash the raw parsed body, never Zod output: Zod strips unknown keys and the stored hash would change (§3.4).
- Pass request values to SQL unchanged. No `?? null` to satisfy `SqlValue`; copy existing `|| null` exactly. D1 throws on
  `undefined`, and that 503 is current behaviour.
- Booking calls `telegram.enqueue` last inside `build`; `/leave` calls `enqueueWithdrawal` before the reservation delete.
- Telegram's roster fetch uses the `game` HttpClient caller (`telegram.mjs:211`).
- Call `background.waitUntil(p)` as a method; never detach it.
- The fixture clock rewrites `strftime(..., 'now')`; new SQL uses only the `'%s'` and `'%f'` formats on `'now'`.
- No `g` flag on route regexes (the route table reuses them).
- Parallel safety, so five worktrees merge without conflicts. Each agent edits only `modules/<its modules>/**`, its
  own facade in `testing/legacy/` and its own `testing/golden/query-count/<owner>.*` files (A accounts; B booking and
  maintenance, plus `testing/legacy/worker.ts`; C auction; D telegram; E collection and publication). Frozen for Phase 2,
  because the Phase 1 close-out already wired them: `application/public.ts` of every module, the `module.ts` signatures
  (§3.3), `composition.ts`, `deps.ts`, `app.ts`, `bridges/**`, `shared/**`, `testing/legacy/{legacy-core,values}.ts`, the
  shared golden harness (`query-scenarios.ts`, `command-sequence.ts`, `golden.ts`, `record-*.ts`) and the lint
  policy. Needing one of them is a stop-and-ask, not an edit.
- No new dependencies: `package.json` and `package-lock.json` stay untouched.
- Golden files are never regenerated. A new scenario goes into the agent's own `<owner>.scenarios.ts` and is recorded
  from the pure old handle, in a fresh process, with `node backend/src/testing/golden/record-query-count.ts <owner>`;
  the diff of the golden file must show additions only (the recorder fails if an existing scenario changed). Details in
  `testing/golden/README.md`.
- Registry slots are pre-wired. When a module is **fully** ported, its agent replaces `null` in
  `modules/<m>/infrastructure/legacy-slot.ts` with `createXLegacySlot(build)`; `build` makes the module api from a
  `CoreDeps`. The adapter already defaults a missing `now` like the old code. Accounts, telegram and collection have
  slots; auction, booking, maintenance and publication are reached by composition or the old `worker.mjs` only.

**Phase 2 — modules** (parallel agents, one worktree each; an agent touches only its own `modules/<m>/` folder and facade):

| Agent | Module(s) | Old source | Suites that must stay green |
| --- | --- | --- | --- |
| A | accounts | `account.mjs` | all |
| B | booking + maintenance | `bookingRoute`, `snapshot`, `applyCommand` usage, `cleanup` | all |
| C | auction | `auction.mjs`, `auction-config.mjs` | all |
| D | telegram | `telegram.mjs` | all |
| E | collection + publication | `collection.mjs`, `publicationRoute`, `gameResponse` | all |

Because the other modules stay bridged, every worktree runs the full suite. Merge order is A, E, D, C, B: providers
before consumers, and booking last because maintenance calls every module's cleanup.

Phase 2 decisions (from the per-module Opus reviews):
- **Slot wiring:** modules with a registry slot define it in `module.ts`
  (`export const xLegacySlot = createXLegacySlot((core) => createXModule(core).api)`); `legacy-slot.ts` only exports
  the factory. Letting `legacy-slot.ts` import `module.ts` would create an import cycle.
- **Request validation is hand-written, not Zod** (exception to D10). In every module the old checks interleave with
  I/O (ownership before 404, roster before lookup, guards queued before `closed` checks), so an up-front schema would
  change which error a request gets. Validation stays in one place per module. Zod remains for `shared/config.ts`.
- **Messages used by more than one module** live in `shared/domain/messages.ts`; the coordinator moves them at merge.
- **Intentional deviation:** a malformed GitHub JWKS response is no longer cached. The old code kept `keys: undefined`
  and failed every pipeline call in the `keys` phase until the one-hour expiry (`collection.mjs:44-50`). Success paths
  are unchanged.
- **Harness gap (fixed after Phase 3b):** `testing/recording-database.ts` deferred `bind()` to `batch()`, so a request that
  bound `undefined` recorded 409 in the golden while D1 throws at bind time (503). The recorder now binds eagerly and the
  `booking-guards` / `POST /enrollment missing revision` golden was re-recorded from `oracles-recorded` (409/24 became 503/14).
- **Out of scope, follow-up after cutover:** the old login has no PKCE and compares CSRF tokens with `!==`. Parity
  keeps both; add PKCE ([RFC 9700](https://www.rfc-editor.org/rfc/rfc9700)) as a separate hardening change.
- **Out of scope, follow-up after cutover:** `revision` is not validated on `/enrollment` (and, by the shared guard path,
  likely `/suggested-time`, `/cancel`, `/change-dungeon`): a missing revision binds `undefined`, D1 throws `D1_TYPE_ERROR`, and the
  client gets a 503 that looks like an outage. Validate `Number.isInteger(revision)` for every revision-bearing command and
  return 400. The old backend behaves the same way, so it is kept for parity.

**Phase 3 — cutover**, in two reviewed steps. CI changes belong here: at HEAD the workflow only lints and tests the
old `dist/server` bundle, so deleting the old files without new gates would leave CI testing nothing.
- **3a, while the old files still exist:** add CI gates (typecheck, unit tests, `check:imports`, golden `--check`,
  build, `test:worker`, `wrangler deploy --dry-run`); prefix the three constants whose names collide with different
  text (`AUCTION_ORIGIN_MISMATCH`, `BOOKING_ORGANIZER_REQUIRED`, `AUCTION_OPERATION_NOT_FOUND`); add a shared message
  inventory test; record every oracle into fixtures in one fresh process (message and SQL inventories in both
  directions, sealing rejection vectors, Telegram formatter outputs, auction history/item/quote outputs, `MARKET`,
  calendar outputs at every Rome DST transition 2026–2036, migration order plus a `sqlite_master` dump); switch the
  tests to the fixtures and prove them green with the old files present.
  Result: calendar fixtures also cover every year rollover 2026/27–2036/37 and a 29h11m07s stride over 2026–2028;
  SQL inventories cover Telegram, collection, worker and local-db code; the migration error text and fixed-IV seal
  vectors are frozen, so the new sealer is proven to write bytes the old `sealed()` reads (rollback safety). CI pins
  Node 24 to match the Dockerfile. The last commit before 3b is the recording commit; tag it `oracles-recorded`.
- **3b, deletion:** the steps below, plus eager `bind()` in `testing/recording-database.ts` (**done** in `71993f9`; the golden
  was re-recorded from `oracles-recorded`), the `**/*.mjs` ESLint
  ignore, `README.md:70-71`, a migration note for local `backend/wrangler.toml` copies still saying
  `main = "worker.mjs"`, `testing/golden/README.md`, and `architecture.test.ts:120` rewritten to assert no
  `backend/*.mjs` import remains. Also: remove both recorder `--check` CI steps and the old-bundle CI steps; delete
  `legacy-sealing.test.ts` and `legacy-slot.test.ts`; repoint `MARKET` in `testing/legacy/values.ts` to the new
  `market.ts`; document in `testing/golden/README.md` that a fixture is only ever re-recorded from a worktree of
  `oracles-recorded` (`git worktree add`), never hand-edited, and that a fixture diff after a Node upgrade is a
  behaviour change to review, not noise. Before the first production deploy: `wrangler deploy --dry-run` and
  `wrangler dev`.

Details: first freeze every oracle test that imports or reads `backend/*.mjs` into
fixtures recorded from the old code (the per-module `legacy-oracle.test.ts` files, `token-sealer` vectors), then move what the facades still need (`LegacyEnv`, `coreFromLegacyEnv`) into
`testing/legacy`. Then remove `installLegacySlots` from `composition.ts`, the slot tests in `composition.test.ts`, every
`legacy-slot.ts`, `src/bridges/`, the bridges and the old `.mjs` files, `build.mjs` and its CI step. Point `main` in
`wrangler.example.toml` and `wrangler.telegram-test.example.json` at `src/platform/workers/index.ts`. Update the
CI workflow (Prettier globs, the test bundle, `wrangler deploy --dry-run`), the README sections "Local development" and
"Personal deployment", and add a smoke test for the Dockerfile. Acceptance: all gates green on both adapters, and none
of these remain: any `backend/*.mjs`, every `backend/*.d.mts`, `src/bridges/`,
`modules/*/infrastructure/legacy-bridge.ts`, any `.mjs` import from `src/testing/legacy/` (the facades stay: they
are the suites' permanent entry point, §5), `testing/golden/record-*.ts` and the recorder checks in `query-count.test.ts` (keep the golden JSON, the scenarios and the pipeline comparison), the `start:devbackend` script, the bridge and `.mjs`
allowances in `scripts/lint/import-policy.ts`, and the old-module oracle comparisons in `migrations.test.ts`,
`calendar.test.ts` and `architecture.test.ts`.

Phase 3b result: the old `backend/*.mjs`, `backend/*.d.mts`, `build.mjs`, the strangler bridge (`src/bridges/`, every
`legacy-slot.ts`, `installLegacySlots`), the golden recorders and the `start:devbackend` script are deleted; the facades in
`testing/legacy` keep their own `LegacyEnv`/`coreFromLegacyEnv` and read `MARKET` from the auction module. CI runs
typecheck, lint, unit tests, the suites against the source and against the Workers bundle, `check:imports`, the build, a Node
smoke test, the Worker deploy dry run, the browser-free UI tests and a Docker image smoke test. Both example Wrangler
configs point at `src/platform/workers/index.ts`. Follow-up done: `recording-database.ts` now binds eagerly and the `booking-guards` / `POST /enrollment missing revision`
golden was re-recorded from `oracles-recorded` (409 with 24 statements became 503 with 14, which is what D1 does).
Production entry verified in workerd: `npm run smoke:worker` (`scripts/smoke-worker.sh`, also a CI step) runs `src/platform/workers/index.ts`
under `wrangler dev` with a local D1 and checks the HTTP contract, both cron triggers and the absence of uncaught exceptions.

## 7. Risks

| Risk | Mitigation |
| --- | --- |
| SQL or ordering drift breaks the atomicity and race guarantees | byte-equivalent SQL; `AtomicCommand` golden tests; the race tests; the reviewer diffs old against new SQL |
| Idempotency hash drift turns in-flight retries into 409 after deploy | golden hash tests (§3.4) |
| D1 and `node:sqlite` behave differently | the Node adapter enforces D1 limits and semantics; the bundle suite; `wrangler dev` smoke check before deploy |
| More queries per request than D1 allows | hard constraint; the reviewer checks query count per route |
| The big-bang PR is hard to review | phase commits, per-phase reviews, §2 as the checklist |
| Cron jobs run twice on Node with replicas | documented: run one replica; Telegram is already lease-protected |
| `node:sqlite` is a release candidate (Stability 1.2) | only the non-production Docker adapter depends on it; the driver sits behind the port |
