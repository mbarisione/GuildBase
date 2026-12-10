import assert from "node:assert/strict";
import { test } from "node:test";
import type { SqlDatabase, SqlStatement, SqlValue } from "../../../shared/application/sql.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import { createFetchClients } from "../../../shared/application/http-client.ts";
import { parseConfig } from "../../../shared/config.ts";
import { createAtomicCommand } from "../../../shared/infrastructure/atomic-command.ts";
import { loadCommandGolden } from "../../../testing/golden/golden.ts";
import type { GoldenCommand, GoldenStatement } from "../../../testing/golden/golden-types.ts";
import { normalizeValue } from "../../../testing/normalize.ts";
import { createTelegramApi } from "../infrastructure/telegram-api.ts";

const ENABLED = {
  TELEGRAM_ENABLED: "true",
  TELEGRAM_BOT_TOKEN: "123456:" + "x".repeat(30),
  TELEGRAM_CHAT_ID: "-100123456",
  TELEGRAM_CHAT_TYPE: "channel",
};

const TELEGRAM_STATEMENT =
  /^(?:UPDATE proposal_instances|INSERT INTO proposal_instances|INSERT INTO telegram_|UPDATE telegram_vacancies)/;

interface Recorded {
  sql: string;
  values: SqlValue[];
}

function recordingDb(batches: Recorded[][]): SqlDatabase {
  const statement = (sql: string, values: SqlValue[]): SqlStatement & Recorded => ({
    sql,
    values,
    bind: (...args) => statement(sql, args),
    first: async <Row>() => null as Row | null,
    all: async () => ({ results: [], meta: { changes: 0 } }),
    run: async () => ({ results: [], meta: { changes: 0 } }),
  });
  return {
    prepare: (sql) => statement(sql, []),
    batch: async (statements) => {
      batches.push((statements as (SqlStatement & Recorded)[]).map(({ sql, values }) => ({ sql, values })));
      return [];
    },
  };
}

const golden = loadCommandGolden();
const GROUP_COMMANDS = golden.commands.filter((command) => command.path !== "/completion");

async function emitted(command: GoldenCommand): Promise<GoldenStatement[]> {
  const batches: Recorded[][] = [];
  const db = recordingDb(batches);
  const core: CoreDeps = {
    config: parseConfig(command.telegram === "pending" ? ENABLED : {}),
    db,
    assets: undefined,
    http: createFetchClients(),
    jwks: undefined,
    background: undefined,
  };
  const api = createTelegramApi(core);
  const now = new Date(command.now);
  const actor = { id: command.actorId };
  const result = await createAtomicCommand(db).commit({
    actorId: command.actorId,
    path: command.path,
    body: command.resolvedBody,
    now,
    build(statements) {
      if (command.path === "/leave") api.enqueueWithdrawal(statements, actor, command.resolvedBody, now);
      api.enqueue(statements, actor, command.resolvedBody, command.path, now);
    },
  });
  assert.equal(result.kind, "committed", command.name);
  const keep = new Set([String(command.resolvedBody.slot)]);
  return (batches[0] as Recorded[])
    .filter(({ sql }) => TELEGRAM_STATEMENT.test(sql))
    .map(({ sql, values }) => ({ sql, values: values.map((value) => normalizeValue(value, { keep })) }));
}

test("enqueue and enqueueWithdrawal emit the recorded Telegram statements, binds and order", async () => {
  assert.ok(GROUP_COMMANDS.length >= 28);
  for (const command of GROUP_COMMANDS)
    assert.deepEqual(
      await emitted(command),
      command.statements.filter(({ sql }) => TELEGRAM_STATEMENT.test(sql)),
      command.name,
    );
});

test("both Telegram states and the withdrawal statements are covered by the recording", () => {
  assert.deepEqual([...new Set(GROUP_COMMANDS.map((command) => command.telegram))].sort(), ["disabled", "pending"]);
  assert.ok(
    GROUP_COMMANDS.some((command) => command.statements.some(({ sql }) => sql.startsWith("UPDATE telegram_vacancies"))),
  );
});

test("/completion never reaches the outbox", async () => {
  const completion = golden.commands.filter((command) => command.path === "/completion");
  assert.ok(completion.length > 0);
  for (const command of completion) assert.deepEqual(await emitted(command), [], command.name);
});
