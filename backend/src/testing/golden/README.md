# Golden data

Frozen records of what the **old** JavaScript backend (`backend/*.mjs`, deleted in Phase 3b) sent to D1 and returned.
They are never regenerated, and never edited by hand, to make a failing test pass. See "Changing a fixture".

| File                              | Records                                                                     | Checked by                                     |
| --------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------- |
| `atomic-command.golden.json`      | every command route: statement batch, bound values and `commands.body_hash` | `shared/infrastructure/atomic-command.test.ts` |
| `query-count/<owner>.golden.json` | per scenario step: HTTP status, statement count and the ordered SQL         | `query-count.test.ts`                          |
| `oracles/*.json`                  | outputs and inventories of the old `.mjs` code (see "Oracle fixtures")      | the per-module frozen-oracle tests             |

Both load through `golden.ts`. UUIDs and timestamps are normalised by `testing/normalize.ts` (`normalizeText`,
`normalizeValue`), the single owner shared by the scenario harness and `testing/recording-database.ts`.

## Atomic commands

`commands` rows live 30 days, so any drift in the hash input turns in-flight retries into `409`s.

Covered: `/propose` (date and slot, with and without character), `/reserve`, `/leave`, `/cancel`, `/change-dungeon`,
`/edit-proposal`, `/enrollment` (close and open), `/suggested-time`, `/completion` (`true`, `false`, `null`),
`/admin/correct`.

Each command is recorded in two Telegram states: `disabled` (no Telegram statements) and `pending` (Telegram configured,
so the vacancy and enrollment statements are part of the batch). Both are asserted.

## Query count

Each module owner has one pair of files in `query-count/`, discovered by name (`<owner>.scenarios.ts` exports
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
telegram) are shared; changing them changes what the goldens mean.

`query-count/*.golden.json` was recorded from the old `handle` with the scenarios in `<owner>.scenarios.ts`. The recorders are gone
from this branch; they live in tag `oracles-recorded` (see "Changing a fixture"). A new scenario goes into the owner's
`<owner>.scenarios.ts` and needs a recording from that tag, because the old handle is the only oracle.

### Correction: eager `bind`

`testing/recording-database.ts` used to forward `bind()` to the inner database only when a statement ran or was batched, so
a value D1 rejects (such as `undefined`) surfaced in `batch()` instead. D1 throws at `bind()` time
([Workers Binding API, type conversion](https://developers.cloudflare.com/d1/worker-api/): `undefined` is not supported and
returns a `D1_TYPE_ERROR`), and the Node adapter does the same. The recorder now binds eagerly. This changed exactly one golden
entry, `booking-guards` / `POST /enrollment missing revision`, from `409` with 24 statements to `503` with 14, which is what
production D1 does. It was re-recorded from the old handle in a worktree of `oracles-recorded` with the eager `bind` (the other six
owners and every oracle fixture checked unchanged there) and is a behaviour correction of the golden, not noise.

## Oracle fixtures

`oracles/*.json` and `modules/accounts/infrastructure/token-sealer.vectors.json` are what the old `backend/*.mjs` code
produced, written by one recorder (`record-oracles.ts`, in tag `oracles-recorded`) in a fresh process. The output is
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

SQL is read the same way on both sides (`sql-inventory.ts`: TypeScript AST, constants substituted, whitespace collapsed; the old
side was read from the `.mjs` sources when `sql.json` was recorded, the new side is read from the `.ts` sources on every test run) and
compared by `sql-parity.ts`; every rename or one-sided statement is an explicit, justified rule in the parity test, and a rule
nothing needs any more fails. `sql-ownership.test.ts` fails when a new file starts sending SQL unnoticed.

Tests read them through `oracles.ts` and import no old module. Message and SQL tests keep both directions: every frozen
old string must exist in the new code, and every new string must exist in the frozen inventory. Like the golden files,
fixtures are never regenerated to make a test pass.

## Changing a fixture

The old modules are deleted, so a fixture can only be produced from the commit that still had them: the local tag
**`oracles-recorded`**. Recorders there (`record-golden.ts` for `atomic-command.golden.json`, `record-query-count.ts` for
`query-count/*`, `record-oracles.ts` for `oracles/*` and the sealing vectors) take `--check` to verify without writing.
`record-golden.ts` drives the old `handle` with `recordingDatabase` around the old `localDB`, a fixed clock
(`2026-12-05T20:00:00Z`) and `tests/support/session.mjs` fixtures, and asserts that each request body, once its slot is
resolved, hashes to the stored `body_hash`.

Rules:

1. **Only re-record from a worktree of the tag**, never in the main checkout and never by hand-editing JSON:

   ```sh
   git worktree add ../guildbase-oracles oracles-recorded
   cd ../guildbase-oracles && npm ci
   node backend/src/testing/golden/record-oracles.ts --check      # must report no drift on an unchanged toolchain
   ```

   Copy the regenerated files back to this branch and commit them on their own, with the reason in the message.
2. **A fixture diff is a behaviour change to review.** That includes a diff that only appears after a Node upgrade
   (`Intl` time zone data, `node:sqlite` or `crypto` behaviour, `localeCompare` ordering in canonical JSON): the recorded
   value is what the old production code did, and the new code must still match it. Decide whether the old behaviour
   or the new toolchain is right; do not accept the new output because the test went green.
3. An existing scenario or fixture is never edited so that a failing test passes. A new scenario is added to the owner's
   `<owner>.scenarios.ts` and recorded from the tag; the diff of the golden must show additions only.
4. If the tag is missing, the fixtures are frozen: fix the new code instead.

## How booking is checked against the atomic-command golden

The tests drive the **new** booking use case and compare the whole batch to the golden:

1. Build a `recordingDatabase` over a seeded database (`seedAccount` from `tests/support/session.mjs`), with the
   same fixed clock as the recording (`2026-12-05T20:00:00Z`).
2. Execute the use case for a golden command (same `actorId`, `path`, `now`, `requestBody`, Telegram state).
3. Take the recorded `batches` entry, map each statement through `normalizeValue(value, { keep })` with `keep` holding
   the identifiers the test fixed on purpose, and `assert.deepEqual` the entire array against `statements`.
4. Assert the idempotency hash equals `bodyHash`.
5. `query-count.test.ts` runs the same scenarios through the new pipeline and must pass unchanged.
