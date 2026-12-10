import { BOOKING_ENV, BOOKING_USERS, commandSequence, snapshotOf } from "../command-sequence.ts";
import { fixture, type Handle, type ScenarioSet } from "../query-scenarios.ts";

const TELEGRAM_ENV = {
  ...BOOKING_ENV,
  TELEGRAM_ENABLED: "true",
  TELEGRAM_BOT_TOKEN: "123456:" + "x".repeat(30),
  TELEGRAM_CHAT_ID: "-100123456",
  TELEGRAM_CHAT_TYPE: "channel",
};

async function telegramCommands(handle: Handle) {
  const scene = await fixture(handle, { env: TELEGRAM_ENV, users: BOOKING_USERS });
  await commandSequence(scene, "count-tg");
  scene.close();
  return scene.steps;
}

async function telegramProposals(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle, { env: TELEGRAM_ENV, users: BOOKING_USERS });
  const proposed = await snapshotOf(
    await call("POST /propose date", "POST", "/propose", {
      user: users.a,
      body: { request_id: "count-tg-read-1", date: "2026-12-05", dungeon_id: "d", suggested_time: "21:00" },
    }),
  );
  const group = proposed.groups[0];
  await call("GET /proposals/:id signed out", "GET", `/proposals/${group?.proposal_id}`);
  await call("GET /proposals/:id active", "GET", `/proposals/${group?.proposal_id}`, { user: users.b });
  await call("POST /cancel", "POST", "/cancel", {
    user: users.a,
    body: { request_id: "count-tg-read-2", slot: group?.slot, revision: group?.revision },
  });
  await call("GET /proposals/:id cancelled", "GET", `/proposals/${group?.proposal_id}`, { user: users.b });
  await call("GET /proposals/:id unknown", "GET", `/proposals/${"f".repeat(32)}`, { user: users.b });
  await call("POST /propose after cancel", "POST", "/propose", {
    user: users.a,
    body: { request_id: "count-tg-read-3", date: "2026-12-05", dungeon_id: "e" },
  });
  close();
  return steps;
}

export const scenarios: ScenarioSet = {
  "telegram-commands": telegramCommands,
  "telegram-proposals": telegramProposals,
};
