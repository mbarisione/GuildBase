# Golden data

Two frozen records of what the **old** `backend/worker.mjs` sends to D1. Neither may be regenerated to make a failing
test pass.

| File                         | Records                                                                     | Checked by                                     |
| ---------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------- |
| `atomic-command.golden.json` | every command route: statement batch, bound values and `commands.body_hash` | `shared/infrastructure/atomic-command.test.ts` |
| `query-count.golden.json`    | per scenario step: HTTP status, statement count and the ordered SQL         | `query-count.test.ts`                          |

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

`query-scenarios.ts` drives a fixed request sequence (`booking`, `rejected`) through any `handle(request, env, ctx)`
and records every statement the database receives, including `batch` members. `query-count.test.ts` runs the new
pipeline and compares it with the frozen file: same statuses, same counts, same SQL in the same order.

## Regenerating (one-off, requires the old modules)

```sh
node backend/src/testing/golden/record-golden.ts
node backend/src/testing/golden/record-query-count.ts
```

Both scripts drive the old `handle` with `recordingDatabase` around the old `localDB`, a fixed clock
(`2026-12-05T20:00:00Z`) and `tests/support/session.mjs` fixtures. The output is deterministic: re-running either script
must leave the files byte-identical. `record-golden.ts` also asserts that each recorded request body, once its slot is
resolved, hashes to the stored `body_hash`.

## Phase 2: porting booking

Do not compare against the old handle. Drive the **new** booking use case and compare the whole batch to the golden:

1. Build a `recordingDatabase` over a seeded database (`seedAccount` from `tests/support/session.mjs`), with the
   same fixed clock as the recorder.
2. Execute the use case for a golden command (same `actorId`, `path`, `now`, `requestBody`, Telegram state).
3. Take the recorded `batches` entry, map each statement through `normalizeValue(value, { keep })` with `keep` holding
   the identifiers the test fixed on purpose, and `assert.deepEqual` the entire array against `statements`.
4. Assert the idempotency hash equals `bodyHash`.
5. Once the port serves the routes, `query-count.test.ts` must still pass unchanged.

When the last module is ported, delete the recorders together with `backend/*.mjs`.
