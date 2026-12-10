# Golden data

Frozen records of what the **old** `backend/worker.mjs` sends to D1. They are never regenerated to make a failing test
pass.

| File                              | Records                                                                     | Checked by                                     |
| --------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------- |
| `atomic-command.golden.json`      | every command route: statement batch, bound values and `commands.body_hash` | `shared/infrastructure/atomic-command.test.ts` |
| `query-count/<owner>.golden.json` | per scenario step: HTTP status, statement count and the ordered SQL         | `query-count.test.ts`                          |
| `oracles/*.json`                  | outputs and inventories of the old `.mjs` code (see "Oracle fixtures")      | the per-module frozen-oracle tests             |

Both load through `golden.ts`. UUIDs and timestamps are normalised by `testing/normalize.ts` (`normalizeText`,
`normalizeValue`), the single owner shared by the recorders and `testing/recording-database.ts`.

## Atomic commands

`commands` rows live 30 days, so any drift in the hash input turns in-flight retries into `409`s.

Covered: `/propose` (date and slot, with and without character), `/reserve`, `/leave`, `/cancel`, `/change-dungeon`,
`/edit-proposal`, `/enrollment` (close and open), `/suggested-time`, `/completion` (`true`, `false`, `null`),
`/admin/correct`.

Each command is recorded in two Telegram states: `disabled` (no Telegram statements) and `pending` (Telegram configured,
so the vacancy and enrollment statements are part of the batch). Both are asserted.

## Query count

Each Phase 2 agent owns one pair of files in `query-count/`, discovered by name (`<owner>.scenarios.ts` exports
`scenarios`, `<owner>.golden.json` holds the recording). `query-count.test.ts` runs every pair through the new pipeline
and compares status, count and the SQL in order. There is no central list.

| Owner         | Phase 2 agent | Scenarios                                                                                   |
| ------------- | ------------- | ------------------------------------------------------------------------------------------- |
| `accounts`    | A             | `/auth/*`, `/account/*`                                                                     |
| `booking`     | B             | `/agenda`, `/me`, `/proposals/:id`, `/maintenance`, `/organizer`, every command, `/admin/*` |
| `auction`     | C             | `/auction/*`                                                                                |
| `telegram`    | D             | the same command sequence with Telegram configured, proposal reads                          |
| `collection`  | E             | `/collection/*` including signed pipeline calls                                             |
| `publication` | E             | `/app/*`: assets, `service.json`, game data, isolated, collected and published versions     |
| `rejected`    | nobody        | pipeline rejections (CORS, 404, signed out); frozen                                         |

`query-scenarios.ts` (the fixture and call harness) and `command-sequence.ts` (the command sequence shared by booking and
telegram) are shared and frozen.

### Recorder

```sh
node backend/src/testing/golden/record-query-count.ts [--check] [<owner>...]
```

It drives the **pure old** `handle` (`backend/worker.mjs`, registry slots empty) in a fresh process. It must never import
`composition.ts`, `bridges/legacy-slots.ts` or `testing/legacy/**`; `query-count.test.ts` checks this transitively. The
output is deterministic: an existing scenario is only compared, never rewritten, and the recorder exits 1 when the old
handle no longer reproduces it. `--check` writes nothing and fails on any drift or any scenario without a recording.

Rules for Phase 2:

1. Golden files are never regenerated and existing scenarios are never edited.
2. A new scenario is allowed only if it is added to the agent's own `<owner>.scenarios.ts` and recorded with the command
   above from the old handle. `git diff` of the golden file must show additions only.
3. `query-count.test.ts` must pass unchanged once the port serves the routes.

## Oracle fixtures

`oracles/*.json` and `modules/accounts/infrastructure/token-sealer.vectors.json` are what the old `backend/*.mjs` code
produces, written by one recorder in a fresh process:

```sh
node backend/src/testing/golden/record-oracles.ts [--check]
```

`--check` writes nothing and fails when the old code no longer reproduces a fixture byte for byte. The output is
deterministic, and the sealing vectors keep their ciphertexts: only the rejection cases are derived from them. The `deterministic`
seals are written by the old `sealed()` with `crypto.getRandomValues` forced to a fixed IV inside the recorder process only; the
new sealer, given the same IV through its `fillRandom` seam, must write the same bytes, so tokens sealed after a rollback-able
deploy still open with the old code.

| File              | Holds                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| `strings.json`    | every string literal of the five old sources that is not SQL: the inventory for message tests            |
| `accounts.json`   | account messages and normalized SQL                                                                      |
| `auction.json`    | raised messages, SQL, `MARKET`, and the outputs of `house`, `quote` and `historyPoints` at a fixed clock |
| `booking.json`    | the messages of every `fail(status, message)` in `worker.mjs`                                            |
| `collection.json` | the verified message list, the Italian-literal scan and the two concatenated messages                    |
| `telegram.json`   | announcement outputs and status classifications for the recorded proposals                               |
| `calendar.json`   | Rome parts, agenda slots and days, cutoffs and expiries: 22 DST transitions, 11 year rollovers (hourly), a 2026-2028 stride |
| `migrations.json` | migration order, the `sqlite_master` dump of a `local-db.mjs` database, `PRAGMA foreign_keys` and the Telegram binding error |
| `sql.json`        | the SQL statements (and booking guard conditions) of `telegram.mjs`, `collection.mjs`, `worker.mjs`, `local-db.mjs`, read statically |

SQL is read the same way on both sides (`sql-inventory.ts`: TypeScript AST, constants substituted, whitespace collapsed) and
compared by `sql-parity.ts`; every rename or one-sided statement is an explicit, justified rule in the parity test, and a rule
nothing needs any more fails. `sql-ownership.test.ts` fails when a new file starts sending SQL unnoticed.

Tests read them through `oracles.ts` and import no old module. Message and SQL tests keep both directions: every frozen
old string must exist in the new code, and every new string must exist in the frozen inventory. Like the golden files,
fixtures are never regenerated to make a test pass.

## Regenerating the atomic-command golden (one-off, requires the old modules)

```sh
node backend/src/testing/golden/record-golden.ts
```

It drives the old `handle` with `recordingDatabase` around the old `localDB`, a fixed clock (`2026-12-05T20:00:00Z`) and
`tests/support/session.mjs` fixtures. Re-running it must leave the file byte-identical. It also asserts that each recorded
request body, once its slot is resolved, hashes to the stored `body_hash`.

## Phase 2: porting booking

Do not compare against the old handle. Drive the **new** booking use case and compare the whole batch to the golden:

1. Build a `recordingDatabase` over a seeded database (`seedAccount` from `tests/support/session.mjs`), with the
   same fixed clock as the recorder.
2. Execute the use case for a golden command (same `actorId`, `path`, `now`, `requestBody`, Telegram state).
3. Take the recorded `batches` entry, map each statement through `normalizeValue(value, { keep })` with `keep` holding
   the identifiers the test fixed on purpose, and `assert.deepEqual` the entire array against `statements`.
4. Assert the idempotency hash equals `bodyHash`.
5. Once the port serves the routes, `query-count.test.ts` must still pass unchanged.

When the last module is ported, delete the recorders together with `backend/*.mjs`. The fixtures stay.
