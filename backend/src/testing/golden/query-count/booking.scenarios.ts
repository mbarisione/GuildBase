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

async function bookingGuards(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle, {
    env: BOOKING_ENV,
    users: { ...BOOKING_USERS, n: { characters: [] } },
  });
  const propose = { request_id: "guard-propose-1", slot: "2026-12-06/21:00", dungeon_id: "d" };
  await call("POST /propose signed out", "POST", "/propose", { body: propose });
  await call("POST /propose other allowed origin", "POST", "/propose", {
    user: users.a,
    origin: "https://mbarisione.github.io",
    body: propose,
  });
  await call("POST /propose wrong csrf", "POST", "/propose", {
    user: users.a,
    headers: { "X-GuildBase-CSRF": "wrong" },
    body: propose,
  });
  await call("GET /admin/participants member", "GET", "/admin/participants", { user: users.a });
  await call("GET /proposals/:id unverified", "GET", `/proposals/${"0".repeat(32)}`, { user: users.n });
  await call("POST /propose unverified", "POST", "/propose", { user: users.n, body: propose });
  await call("POST /propose past departure", "POST", "/propose", {
    user: users.a,
    body: { request_id: "guard-past-1", slot: "2026-12-05/21:00", dungeon_id: "d" },
  });
  await call("POST /propose bad date", "POST", "/propose", {
    user: users.a,
    body: { request_id: "guard-date-1", date: "2027-01-01", dungeon_id: "d" },
  });
  await call("POST /propose bad role", "POST", "/propose", {
    user: users.a,
    body: { ...propose, request_id: "guard-role-1", character_id: "a", role: "bard" },
  });
  await call("POST /propose first", "POST", "/propose", { user: users.a, body: propose });
  await call("POST /reserve stale revision", "POST", "/reserve", {
    user: users.b,
    body: { request_id: "guard-stale-1", slot: propose.slot, character_id: "b", role: "healer", revision: 9 },
  });
  await call("POST /reserve invalid role", "POST", "/reserve", {
    user: users.b,
    body: { request_id: "guard-role-2", slot: propose.slot, character_id: "b", role: "bard", revision: 1 },
  });
  await call("POST /reserve with dungeon", "POST", "/reserve", {
    user: users.b,
    body: {
      request_id: "guard-dungeon-1",
      slot: propose.slot,
      character_id: "b",
      role: "dps",
      revision: 1,
      dungeon_id: "d",
    },
  });
  await call("POST /reserve unknown character", "POST", "/reserve", {
    user: users.a,
    body: { request_id: "guard-char-1", slot: propose.slot, character_id: "zzz", role: "dps", revision: 1 },
  });
  await call("POST /edit-proposal revision missing", "POST", "/edit-proposal", {
    user: users.a,
    body: { request_id: "guard-edit-1", slot: propose.slot, dungeon_id: "e" },
  });
  await call("POST /edit-proposal other creator", "POST", "/edit-proposal", {
    user: users.b,
    body: { request_id: "guard-edit-2", slot: propose.slot, revision: 1, dungeon_id: "e" },
  });
  await call("POST /enrollment missing revision", "POST", "/enrollment", {
    user: users.a,
    body: { request_id: "guard-enroll-1", slot: propose.slot, closed: true },
  });
  await call("POST /enrollment historic proposal", "POST", "/enrollment", {
    user: users.a,
    body: { request_id: "guard-enroll-2", slot: propose.slot, revision: 1, closed: true },
  });
  await call("POST /cancel other creator", "POST", "/cancel", {
    user: users.b,
    body: { request_id: "guard-cancel-1", slot: propose.slot, revision: 1 },
  });
  await call("POST /leave unknown slot", "POST", "/leave", {
    user: users.b,
    body: { request_id: "guard-leave-1", slot: "2026-12-07/21:00" },
  });
  await call("POST /leave without slot", "POST", "/leave", {
    user: users.b,
    body: { request_id: "guard-leave-2" },
  });
  await call("POST /completion invalid flag", "POST", "/completion", {
    user: users.b,
    body: { request_id: "guard-complete-1", character_id: "b", dungeon_id: "d", completed: "yes" },
  });
  await call("POST /completion foreign character", "POST", "/completion", {
    user: users.b,
    body: { request_id: "guard-complete-2", character_id: "a", dungeon_id: "d", completed: true },
  });
  await call("POST /admin/correct unknown participant", "POST", "/admin/correct", {
    user: users.o,
    body: { request_id: "guard-correct-1", slot: propose.slot, participant_id: "nobody" },
  });
  await call("GET /admin/roster trailing slash", "GET", "/admin/roster/", { user: users.o });
  await call("DELETE /me", "DELETE", "/me", { user: users.a });
  close();
  return steps;
}

async function bookingMaintenance(handle: Handle) {
  const { steps, call, close } = await fixture(handle, { env: { COLLECTION_ENABLED: "true" } });
  await call("GET /agenda collection cleanup", "GET", "/agenda");
  close();
  return steps;
}

export const scenarios: ScenarioSet = {
  booking,
  "booking-commands": bookingCommands,
  "booking-rejected": bookingRejected,
  "booking-guards": bookingGuards,
  "booking-maintenance": bookingMaintenance,
};
