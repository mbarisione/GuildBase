import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAccount, seedSession, type SeededAccount } from "../../../../../tests/support/session.mjs";
import { createApp } from "../../../app.ts";
import { createNodeSqliteDatabase } from "../../../platform/node/sqlite-database.ts";
import { createTestDeps } from "../../../testing/fakes.ts";
import { COMMAND_GUARD, loadCommandGolden } from "../../../testing/golden/golden.ts";
import type { GoldenCommand } from "../../../testing/golden/golden-types.ts";
import { normalizeValue } from "../../../testing/normalize.ts";
import { recordingDatabase } from "../../../testing/recording-database.ts";

const HOST = "https://fixture.invalid";
const golden = loadCommandGolden();
const NOW = new Date(golden.commands[0]?.now ?? "");
const KEEP = new Set(golden.commands.map((command) => command.resolvedBody.slot as string));

const TELEGRAM = {
  TELEGRAM_ENABLED: "true",
  TELEGRAM_BOT_TOKEN: "123456:" + "x".repeat(30),
  TELEGRAM_CHAT_ID: "-100123456",
  TELEGRAM_CHAT_TYPE: "channel",
};

async function setup(telegram: boolean, record = true) {
  const inner = createNodeSqliteDatabase(":memory:", { clock: () => NOW.getTime() });
  const db = recordingDatabase(inner);
  const { deps } = createTestDeps({
    db: record ? db : inner,
    background: false,
    bindings: {
      ORGANIZERS_ENABLED: "true",
      ...(telegram ? TELEGRAM : {}),
      TEST_ROSTER: { members: ["a", "b", "o"].map((id) => ({ id })) },
      TEST_CATALOG: {
        dungeons: [
          { id: "d", party_size: 5 },
          { id: "e", party_size: 5 },
        ],
      },
    },
  });
  const app = createApp(deps);
  const users: Record<string, SeededAccount> = {};
  for (const [id, organizer] of [
    ["a", false],
    ["b", false],
    ["o", true],
  ] as const)
    users["user-" + id] = await seedAccount(inner, { id: "user-" + id, characterIds: [id], now: NOW, organizer });
  const send = (
    user: { headers(origin: string, method?: string): Record<string, string> },
    path: string,
    body: unknown,
  ) =>
    app(
      new Request(HOST + path, {
        method: "POST",
        headers: { ...user.headers(HOST, "POST"), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { now: NOW },
    );
  const count = async (table: string) =>
    ((await inner.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()) as { n: number }).n;
  return { inner, db, users, send, count, close: () => inner.close() };
}

const hashOf = async (inner: Awaited<ReturnType<typeof setup>>["inner"], command: GoldenCommand) =>
  (
    await inner
      .prepare("SELECT body_hash FROM commands WHERE participant_id=? AND request_id=?")
      .bind(command.actorId, command.requestBody.request_id as string)
      .first<{ body_hash: string }>()
  )?.body_hash;

for (const state of ["disabled", "pending"] as const)
  test(`every booking command writes exactly the golden batch and hash (Telegram ${state})`, async () => {
    const { inner, db, users, send, close } = await setup(state === "pending");
    let proposal = "";
    for (const command of golden.commands.filter((candidate) => candidate.telegram === state)) {
      const body = {
        ...command.requestBody,
        ...("proposal_id" in command.requestBody ? { proposal_id: proposal } : {}),
      };
      db.batches.length = 0;
      const response = await send(users[command.actorId] as SeededAccount, command.path, body);
      assert.equal(response.status, 200, command.name);
      const agenda = (await response.json()) as { groups: { proposal_id: string }[] };
      proposal ||= agenda.groups[0]?.proposal_id ?? "";
      const batch = db.batches.find((statements) => statements[0]?.sql.startsWith(COMMAND_GUARD));
      assert.ok(batch, command.name);
      assert.deepEqual(
        batch.map(({ sql, values }) => ({ sql, values: values.map((value) => normalizeValue(value, { keep: KEEP })) })),
        command.statements,
        command.name,
      );
      assert.equal(await hashOf(inner, command), command.bodyHash, command.name);
    }
    close();
  });

test("one account is idempotent across devices: a second session replays the same command without new writes", async () => {
  const { inner, users, send, close } = await setup(false);
  const user = users["user-a"] as SeededAccount;
  const phone = await seedSession(inner, user.accountId, { now: NOW });
  const body = { request_id: "devices-propose-1", slot: "2026-12-06/21:00", dungeon_id: "d" };
  assert.equal((await send(user, "/propose", body)).status, 200);
  assert.equal((await send(phone, "/propose", body)).status, 200);
  const count = async (table: string) =>
    ((await inner.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()) as { n: number }).n;
  assert.equal(await count("commands"), 1);
  assert.equal(await count("audit"), 1);
  assert.equal(await count("groups"), 1);
  assert.equal(((await inner.prepare("SELECT revision FROM groups").first()) as { revision: number }).revision, 1);
  const reused = await send(phone, "/propose", { ...body, dungeon_id: "e" });
  assert.equal(reused.status, 409);
  assert.deepEqual(await reused.json(), { error: "Identificatore già usato per una richiesta diversa." });
  close();
});

test("an undefined request value is a generic 503, as on D1, not a conflict", async () => {
  const { users, send, count, close } = await setup(false, false);
  const user = users["user-a"] as SeededAccount;
  const failed = await send(user, "/enrollment", {
    request_id: "bind-error-1",
    slot: "2026-12-06/21:00",
    closed: true,
  });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: "Servizio condiviso temporaneamente non disponibile." });
  assert.equal(await count("commands"), 0);
  close();
});
