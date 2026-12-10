import assert from "node:assert/strict";
import { test } from "node:test";
import { agendaDays, agendaSlots } from "../../calendar/application/public.ts";
import { buildAgenda, readAgenda } from "./agenda.ts";
import type { AgendaRows, GroupRow, ReservationRow } from "./ports.ts";

const NOW = new Date("2026-12-05T20:00:00.000Z");

const group = (slot: string): GroupRow => ({
  slot,
  starts_at: "2026-12-06T20:00:00.000Z",
  dungeon_id: "d",
  creator_id: "user-a",
  revision: 1,
  cancelled: 0,
  updated_at: "2026-12-05T20:00:00.000Z",
  proposal_id: null,
  departure_day: null,
  suggested_time: null,
  enrollment_closed: null,
  expires_at: null,
});

const seat = (slot: string, participant: string, index: number): ReservationRow => ({
  slot,
  participant_id: participant,
  nickname: participant,
  character_id: `c-${participant}`,
  role: "dps",
  seat: index,
  confirmed_revision: 1,
});

const rows: AgendaRows = {
  groups: [group("s1"), group("s2"), group("s3")],
  reservations: [seat("s1", "a", 2), seat("s2", "b", 2), seat("s1", "c", 3)],
  completions: [{ character_id: "c", dungeon_id: "d", confirmed_at: "t", participant_id: "p", nickname: "n" }],
  overrides: [{ character_id: "c", dungeon_id: "d", updated_at: "t" }],
  hiddenCharacterIds: ["alt"],
};

test("each group carries the reservations of its own slot, in query order", () => {
  const agenda = buildAgenda(rows, NOW);
  assert.deepEqual(
    agenda.groups.map((entry) => [entry.slot, entry.participants.map((p) => p.participant_id)]),
    [
      ["s1", ["a", "c"]],
      ["s2", ["b"]],
      ["s3", []],
    ],
  );
});

test("the agenda keeps the old field order and the calendar's slots and days", () => {
  const agenda = buildAgenda(rows, NOW);
  assert.deepEqual(Object.keys(agenda), [
    "hidden_character_ids",
    "server_time",
    "timezone",
    "retention_days",
    "slots",
    "days",
    "groups",
    "manual_completions",
    "completion_overrides",
  ]);
  assert.equal(agenda.server_time, "2026-12-05T20:00:00.000Z");
  assert.equal(agenda.timezone, "Europe/Rome");
  assert.equal(agenda.retention_days, 30);
  assert.deepEqual(agenda.slots, agendaSlots(NOW));
  assert.deepEqual(agenda.days, agendaDays(NOW));
  assert.deepEqual(agenda.hidden_character_ids, ["alt"]);
  assert.equal(agenda.manual_completions, rows.completions);
  assert.equal(agenda.completion_overrides, rows.overrides);
  assert.deepEqual(Object.keys(agenda.groups[0] ?? {}).slice(-2), ["expires_at", "participants"]);
});

test("reading the agenda asks the repository once", async () => {
  let reads = 0;
  const agenda = await readAgenda(
    {
      repository: {
        agendaRows: async () => {
          reads++;
          return rows;
        },
      } as never,
    },
    NOW,
  );
  assert.equal(reads, 1);
  assert.equal(agenda.groups.length, 3);
});
