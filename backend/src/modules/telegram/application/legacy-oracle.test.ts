import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import Legacy from "../../../../telegram.mjs";
import * as messages from "../domain/messages.ts";
import { announcement } from "./announcement.ts";
import type { Catalog, Roster } from "./ports.ts";
import { proposalStatus } from "./proposal-status.ts";
import type { TelegramProposal } from "./public.ts";

const NOW = new Date("2026-12-01T10:00:00Z");
const ID = "a".repeat(32);
const roster: Roster = { members: ["1", "2", "3", "4", "5"].map((id) => ({ id, name: "Character " + id })) };
const catalog: Catalog = { dungeons: [{ id: "a", name: "Hall of Thanes" }] };

const proposal = (overrides: Partial<TelegramProposal> = {}): TelegramProposal => ({
  id: ID,
  proposal_id: ID,
  slot: "slot",
  starts_at: "2026-12-22T20:00:00.000Z",
  dungeon_id: "a",
  creator_id: "u",
  revision: 2,
  cancelled: 0,
  is_current: 1,
  created_at: "x",
  updated_at: "x",
  departure_day: null,
  suggested_time: null,
  enrollment_closed: null,
  expires_at: null,
  participants: [],
  ...overrides,
});

const person = (id: string, role: "tank" | "healer" | "dps", confirmed_revision = 2) => ({
  participant_id: "p" + id,
  nickname: "n" + id,
  character_id: id,
  role,
  confirmed_revision,
});

const variants: [string, TelegramProposal, Date][] = [
  ["empty", proposal(), NOW],
  ["cancelled", proposal({ cancelled: 1 }), NOW],
  ["not current", proposal({ is_current: 0 }), NOW],
  ["expired", proposal(), new Date("2027-01-01T00:00:00Z")],
  ["day proposal", proposal({ departure_day: "2026-12-22", expires_at: "2026-12-22T23:00:00.000Z" }), NOW],
  [
    "day proposal with time and closed enrollment",
    proposal({
      departure_day: "2026-12-22",
      suggested_time: "21:30",
      enrollment_closed: 1,
      expires_at: "2026-12-22T23:00:00.000Z",
    }),
    NOW,
  ],
  [
    "sorted, stale and unknown characters",
    proposal({ participants: [person("3", "dps"), person("9", "tank", 1), person("1", "healer"), person("2", "dps")] }),
    NOW,
  ],
  [
    "full group",
    proposal({
      participants: [
        person("1", "tank"),
        person("2", "healer"),
        person("3", "dps"),
        person("4", "dps"),
        person("5", "dps"),
      ],
    }),
    NOW,
  ],
  [
    "one seat left",
    proposal({ participants: [person("1", "tank"), person("2", "healer"), person("3", "dps"), person("4", "dps")] }),
    NOW,
  ],
  ["control characters", proposal({ dungeon_id: "x\u0001y\n" + "z".repeat(200) }), NOW],
];

test("announcements match the old formatter for every proposal shape", () => {
  for (const [name, p, now] of variants) {
    assert.deepEqual(
      announcement(p, roster, catalog, undefined, now),
      Legacy.message(p, roster, catalog, undefined, now),
      name,
    );
    assert.deepEqual(
      announcement(p, roster, catalog, "https://example.test/app/", now),
      Legacy.message(p, roster, catalog, "https://example.test/app/", now),
      name,
    );
  }
});

test("status matches the old classification at every boundary", () => {
  const boundary = Date.parse("2026-12-22T21:00:00.000Z");
  for (const p of [
    proposal(),
    proposal({ cancelled: 1 }),
    proposal({ is_current: 0 }),
    proposal({ expires_at: "2026-12-22T23:00:00.000Z" }),
  ])
    for (const at of [NOW.getTime(), boundary - 1, boundary, boundary + 1, Date.parse("2026-12-22T23:00:00.000Z")])
      assert.equal(proposalStatus(p, new Date(at)), Legacy.status(p, new Date(at)));
  assert.equal(proposalStatus(null, NOW), "expired");
});

const source = (file: string) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const old = source("../../../../telegram.mjs");
const current = source("../domain/messages.ts") + source("./announcement.ts");

const USER_FACING = [
  "Orario indicativo ",
  "Orario da concordare",
  "Proposta annullata.",
  "Partenza passata.",
  "Iscrizioni chiuse dal proponente.",
  "Nessun posto prenotato.",
  "Gruppo al completo · 0 posti liberi",
  "Personaggio",
  " Da riconfermare dopo il cambio di istanza.",
  "posto libero",
  "posti liberi",
  "Apri e prenotati",
  "Apri proposta",
  "Apri il gruppo",
  " si è prenotato come ",
  "Si \\u00e8 liberato un posto",
  ", ore ",
];

test("every user-facing string of the old source still appears in the new source", () => {
  for (const text of USER_FACING) {
    assert.ok(old.includes(text), "old: " + text);
    assert.ok(current.includes(text), "new: " + text);
  }
});

test("every string constant of the new messages appears in the old source", () => {
  const strings = Object.values(messages).filter((value) => typeof value === "string") as string[];
  assert.ok(strings.length >= 13);
  for (const value of strings) assert.ok(old.includes(value), value);
});
