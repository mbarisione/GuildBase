import crypto from "node:crypto";
import fs from "node:fs";
import { seedAccount, type SeededAccount } from "../../../../tests/support/session.mjs";
import { localDB } from "../../../local-db.mjs";
import { handle } from "../../../worker.mjs";
import type { LegacyEnv } from "../../bridges/legacy-env.ts";
import { normalizeValue } from "../normalize.ts";
import { recordingDatabase } from "../recording-database.ts";
import { COMMAND_GUARD } from "./golden.ts";
import type { GoldenCommand, GoldenFile, GoldenStatement, TelegramState } from "./golden-types.ts";

const HOST = "https://fixture.invalid";
const NOW = new Date("2026-12-05T20:00:00Z");
const OUTPUT = new URL("./atomic-command.golden.json", import.meta.url);

const TELEGRAM_BINDINGS = {
  TELEGRAM_ENABLED: "true",
  TELEGRAM_BOT_TOKEN: "123456:" + "x".repeat(30),
  TELEGRAM_CHAT_ID: "-100123456",
  TELEGRAM_CHAT_TYPE: "channel",
};

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const canonical = (value: unknown) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );

async function recordPass(telegram: TelegramState): Promise<GoldenCommand[]> {
  const inner = localDB();
  const db = recordingDatabase(inner);
  const env: LegacyEnv = {
    DB: db,
    ORGANIZERS_ENABLED: "true",
    ...(telegram === "pending" ? TELEGRAM_BINDINGS : {}),
    TEST_ROSTER: { members: ["a", "b", "o"].map((id) => ({ id })) },
    TEST_CATALOG: {
      dungeons: [
        { id: "d", party_size: 5 },
        { id: "e", party_size: 5 },
      ],
    },
  };
  const seed = (id: string, characterIds: string[], organizer = false) =>
    seedAccount(inner, { id: "user-" + id, nickname: id.toUpperCase(), characterIds, now: NOW, organizer });
  const users: Record<string, SeededAccount> = {
    a: await seed("a", ["a"]),
    b: await seed("b", ["b"]),
    o: await seed("o", ["o"], true),
  };
  const suffix = telegram === "pending" ? "-telegram" : "";
  const commands: GoldenCommand[] = [];
  const derivedSlots = new Set<string>();

  const slotOf = async (body: Record<string, unknown>, actor: string, requestId: string) => {
    if (typeof body.proposal_id === "string") {
      const row = await inner
        .prepare("SELECT slot FROM proposal_instances WHERE id=?")
        .bind(body.proposal_id)
        .first<{ slot: string }>();
      return row?.slot;
    }
    if (typeof body.date === "string") {
      const digest = sha256(actor + ":" + requestId);
      const slot = [
        digest.slice(0, 8),
        digest.slice(8, 12),
        digest.slice(12, 16),
        digest.slice(16, 20),
        digest.slice(20, 32),
      ].join("-");
      derivedSlots.add(slot);
      return slot;
    }
    return body.slot;
  };

  async function run(name: string, user: string, path: string, body: Record<string, unknown>) {
    const actor = users[user]!;
    const commandName = name + suffix;
    const requestBody = { request_id: "golden-" + commandName, ...body };
    const slot = await slotOf(requestBody, actor.id, requestBody.request_id);
    db.batches.length = 0;
    const response = await handle(
      new Request(HOST + path, {
        method: "POST",
        headers: { ...actor.headers(HOST, "POST"), "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      }),
      env,
      NOW,
    );
    if (response.status !== 200) throw new Error(`${commandName}: HTTP ${response.status} ${await response.text()}`);
    const batch = db.batches.find((statements) => statements[0]?.sql.startsWith(COMMAND_GUARD));
    if (!batch) throw new Error(`${commandName}: no command batch recorded`);
    const stored = await inner
      .prepare("SELECT body_hash FROM commands WHERE participant_id=? AND request_id=?")
      .bind(actor.id, requestBody.request_id)
      .first<{ body_hash: string }>();
    const resolvedBody: Record<string, unknown> =
      slot !== undefined && path !== "/completion" ? { ...requestBody, slot } : requestBody;
    if (sha256(canonical([path, resolvedBody])) !== stored?.body_hash)
      throw new Error(`${commandName}: resolved body does not reproduce the stored hash`);
    const statements: GoldenStatement[] = batch.map(({ sql, values }) => ({
      sql,
      values: values.map((value) => normalizeValue(value, { keep: derivedSlots })),
    }));
    commands.push({
      name: commandName,
      telegram,
      actorId: actor.id,
      path,
      now: NOW.toISOString(),
      requestBody,
      resolvedBody,
      bodyHash: stored.body_hash,
      statements,
    });
    return response.json() as Promise<{ groups: { slot: string; proposal_id: string }[] }>;
  }

  const day = await run("propose-date-with-character", "a", "/propose", {
    date: "2026-12-05",
    dungeon_id: "d",
    suggested_time: "21:00",
    character_id: "a",
    role: "tank",
  });
  const proposal = day.groups[0]!.proposal_id;
  await run("propose-slot", "a", "/propose", { slot: "2026-12-06/21:00", dungeon_id: "d" });
  await run("propose-slot-with-character", "a", "/propose", {
    slot: "2026-12-06/23:00",
    dungeon_id: "d",
    character_id: "a",
    role: "dps",
  });
  await run("propose-date", "b", "/propose", { date: "2026-12-07", dungeon_id: "e" });
  await run("reserve", "b", "/reserve", { proposal_id: proposal, character_id: "b", role: "healer", revision: 1 });
  await run("suggested-time", "a", "/suggested-time", { proposal_id: proposal, revision: 1, suggested_time: "22:30" });
  await run("enrollment-close", "a", "/enrollment", { proposal_id: proposal, revision: 1, closed: true });
  await run("enrollment-open", "a", "/enrollment", { proposal_id: proposal, revision: 1, closed: false });
  await run("edit-proposal", "a", "/edit-proposal", {
    proposal_id: proposal,
    revision: 1,
    dungeon_id: "e",
    suggested_time: "22:00",
    expected_time: "22:30",
  });
  await run("change-dungeon", "a", "/change-dungeon", { slot: "2026-12-06/21:00", revision: 1, dungeon_id: "e" });
  await run("leave", "b", "/leave", { proposal_id: proposal });
  await run("reserve-again", "b", "/reserve", {
    proposal_id: proposal,
    character_id: "b",
    role: "healer",
    revision: 2,
  });
  await run("admin-correct", "o", "/admin/correct", { proposal_id: proposal, participant_id: "user-b" });
  await run("cancel", "a", "/cancel", { slot: "2026-12-06/21:00", revision: 2 });
  await run("completion-true", "b", "/completion", { character_id: "b", dungeon_id: "d", completed: true });
  await run("completion-false", "b", "/completion", { character_id: "b", dungeon_id: "d", completed: false });
  await run("completion-null", "b", "/completion", { character_id: "b", dungeon_id: "d", completed: null });
  inner.close();
  return commands;
}

const commands = [...(await recordPass("disabled")), ...(await recordPass("pending"))];
const file: GoldenFile = { generatedBy: "backend/src/testing/golden/record-golden.ts", commands };
fs.writeFileSync(OUTPUT, JSON.stringify(file, null, 2) + "\n");
console.log(`Recorded ${commands.length} commands to ${OUTPUT.pathname}`);
