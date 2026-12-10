import type { Fixture, FixtureOptions } from "./query-scenarios.ts";

export interface Snapshot {
  groups: { slot: string; proposal_id: string; revision: number }[];
}

export const BOOKING_ENV = {
  ORGANIZERS_ENABLED: "true",
  TEST_ROSTER: { members: ["a", "b", "o"].map((id) => ({ id })) },
  TEST_CATALOG: {
    dungeons: [
      { id: "d", party_size: 5 },
      { id: "e", party_size: 5 },
    ],
  },
};

export const BOOKING_USERS: NonNullable<FixtureOptions["users"]> = {
  a: { characters: ["a"] },
  b: { characters: ["b"] },
  o: { characters: ["o"], organizer: true },
};

export const snapshotOf = async (response: Response): Promise<Snapshot> => (await response.json()) as Snapshot;

export async function commandSequence(
  { users, call }: Pick<Fixture, "users" | "call">,
  prefix: string,
): Promise<string> {
  const id = (name: string) => `${prefix}-${name}`;
  const day = await snapshotOf(
    await call("POST /propose date", "POST", "/propose", {
      user: users.a,
      body: {
        request_id: id("propose-date"),
        date: "2026-12-05",
        dungeon_id: "d",
        suggested_time: "21:00",
        character_id: "a",
        role: "tank",
      },
    }),
  );
  const proposal = day.groups[0]?.proposal_id ?? "";
  await call("GET /proposals/:id", "GET", `/proposals/${proposal}`, { user: users.b });
  await call("POST /reserve", "POST", "/reserve", {
    user: users.b,
    body: { request_id: id("reserve"), proposal_id: proposal, character_id: "b", role: "healer", revision: 1 },
  });
  await call("POST /suggested-time", "POST", "/suggested-time", {
    user: users.a,
    body: { request_id: id("suggested"), proposal_id: proposal, revision: 1, suggested_time: "22:30" },
  });
  await call("POST /enrollment close", "POST", "/enrollment", {
    user: users.a,
    body: { request_id: id("enroll-close"), proposal_id: proposal, revision: 1, closed: true },
  });
  await call("POST /enrollment open", "POST", "/enrollment", {
    user: users.a,
    body: { request_id: id("enroll-open"), proposal_id: proposal, revision: 1, closed: false },
  });
  await call("POST /edit-proposal", "POST", "/edit-proposal", {
    user: users.a,
    body: {
      request_id: id("edit"),
      proposal_id: proposal,
      revision: 1,
      dungeon_id: "e",
      suggested_time: "22:00",
      expected_time: "22:30",
    },
  });
  await call("POST /propose slot", "POST", "/propose", {
    user: users.a,
    body: { request_id: id("propose-slot"), slot: "2026-12-06/21:00", dungeon_id: "d" },
  });
  await call("POST /change-dungeon", "POST", "/change-dungeon", {
    user: users.a,
    body: { request_id: id("change"), slot: "2026-12-06/21:00", revision: 1, dungeon_id: "e" },
  });
  await call("POST /leave", "POST", "/leave", {
    user: users.b,
    body: { request_id: id("leave"), proposal_id: proposal },
  });
  await call("POST /reserve again", "POST", "/reserve", {
    user: users.b,
    body: { request_id: id("reserve-again"), proposal_id: proposal, character_id: "b", role: "healer", revision: 2 },
  });
  await call("POST /admin/correct", "POST", "/admin/correct", {
    user: users.o,
    body: { request_id: id("correct"), proposal_id: proposal, participant_id: "user-b" },
  });
  await call("POST /cancel", "POST", "/cancel", {
    user: users.a,
    body: { request_id: id("cancel"), slot: "2026-12-06/21:00", revision: 2 },
  });
  await call("POST /completion true", "POST", "/completion", {
    user: users.b,
    body: { request_id: id("complete-true"), character_id: "b", dungeon_id: "d", completed: true },
  });
  await call("POST /completion false", "POST", "/completion", {
    user: users.b,
    body: { request_id: id("complete-false"), character_id: "b", dungeon_id: "d", completed: false },
  });
  await call("POST /completion null", "POST", "/completion", {
    user: users.b,
    body: { request_id: id("complete-null"), character_id: "b", dungeon_id: "d", completed: null },
  });
  return proposal;
}
