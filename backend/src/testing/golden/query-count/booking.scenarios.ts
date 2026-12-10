import { BOOKING_ENV, BOOKING_USERS, commandSequence, snapshotOf } from "../command-sequence.ts";
import { fixture, type Handle, type ScenarioSet } from "../query-scenarios.ts";

async function booking(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle);
  await call("GET /agenda", "GET", "/agenda");
  const proposed = await snapshotOf(
    await call("POST /propose", "POST", "/propose", {
      user: users.a,
      body: { request_id: "count-propose-1", slot: "2026-12-06/21:00", dungeon_id: "d" },
    }),
  );
  const group = proposed.groups.find((candidate) => candidate.proposal_id);
  await call("POST /reserve", "POST", "/reserve", {
    user: users.b,
    body: {
      request_id: "count-reserve-1",
      proposal_id: group?.proposal_id,
      character_id: "b",
      role: "healer",
      revision: 1,
    },
  });
  await call("GET /me", "GET", "/me", { user: users.b });
  await call("GET /proposals/:id", "GET", `/proposals/${group?.proposal_id}`, { user: users.b });
  await call("POST /completion", "POST", "/completion", {
    user: users.b,
    body: { request_id: "count-completion-1", character_id: "b", dungeon_id: "d", completed: true },
  });
  await call("POST /leave", "POST", "/leave", {
    user: users.b,
    body: { request_id: "count-leave-1", proposal_id: group?.proposal_id },
  });
  await call("POST /cancel", "POST", "/cancel", {
    user: users.a,
    body: { request_id: "count-cancel-1", slot: group?.slot, revision: group?.revision },
  });
  close();
  return steps;
}

async function bookingCommands(handle: Handle) {
  const scene = await fixture(handle, { env: BOOKING_ENV, users: BOOKING_USERS });
  const { users, steps, call, close } = scene;
  await call("GET /organizer", "GET", "/organizer");
  await call("POST /maintenance", "POST", "/maintenance", { body: {} });
  await call("GET /agenda/", "GET", "/agenda/");
  await call("GET /me signed out", "GET", "/me");
  await call("GET /me", "GET", "/me", { user: users.a });
  await call("GET /admin/roster member", "GET", "/admin/roster", { user: users.a });
  await call("GET /admin/roster organizer", "GET", "/admin/roster", { user: users.o });
  await call("GET /admin/participants organizer", "GET", "/admin/participants", { user: users.o });
  await commandSequence(scene, "count-seq");
  close();
  return steps;
}

async function bookingRejected(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle, { env: BOOKING_ENV, users: BOOKING_USERS });
  await call("POST /reserve invalid json", "POST", "/reserve", { user: users.b, raw: "{" });
  await call("POST /reserve array body", "POST", "/reserve", { user: users.b, raw: "[]" });
  await call("POST /reserve oversized", "POST", "/reserve", {
    user: users.b,
    raw: JSON.stringify({ pad: "x".repeat(8200) }),
  });
  await call("POST /admin/correct member", "POST", "/admin/correct", {
    user: users.a,
    body: { request_id: "reject-correct-1", proposal_id: "none", participant_id: "user-b" },
  });
  await call("GET /nope signed in", "GET", "/nope", { user: users.a });
  await call("POST /nope signed in", "POST", "/nope", { user: users.a, body: { request_id: "reject-unknown-1" } });
  await call("POST /propose foreign character", "POST", "/propose", {
    user: users.a,
    body: {
      request_id: "reject-foreign-1",
      slot: "2026-12-06/21:00",
      dungeon_id: "d",
      character_id: "b",
      role: "tank",
    },
  });
  await call("POST /propose unknown dungeon", "POST", "/propose", {
    user: users.a,
    body: { request_id: "reject-dungeon-1", slot: "2026-12-06/21:00", dungeon_id: "zzz" },
  });
  await call("POST /propose missing request id", "POST", "/propose", {
    user: users.a,
    body: { slot: "2026-12-06/21:00", dungeon_id: "d" },
  });
  await call("POST /propose first", "POST", "/propose", {
    user: users.a,
    body: { request_id: "reject-replay-1", slot: "2026-12-06/23:00", dungeon_id: "d" },
  });
  await call("POST /propose replay", "POST", "/propose", {
    user: users.a,
    body: { request_id: "reject-replay-1", slot: "2026-12-06/23:00", dungeon_id: "d" },
  });
  await call("POST /propose replay different body", "POST", "/propose", {
    user: users.a,
    body: { request_id: "reject-replay-1", slot: "2026-12-06/23:00", dungeon_id: "e" },
  });
  await call("POST /reserve unknown proposal", "POST", "/reserve", {
    user: users.b,
    body: {
      request_id: "reject-reserve-1",
      proposal_id: "0".repeat(32),
      character_id: "b",
      role: "healer",
      revision: 1,
    },
  });
  await call("GET /proposals/:id unknown", "GET", `/proposals/${"0".repeat(32)}`, { user: users.b });
  close();
  return steps;
}

export const scenarios: ScenarioSet = {
  booking,
  "booking-commands": bookingCommands,
  "booking-rejected": bookingRejected,
};
