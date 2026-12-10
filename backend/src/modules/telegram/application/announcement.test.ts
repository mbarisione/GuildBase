import assert from "node:assert/strict";
import { test } from "node:test";
import { announcement, vacancyAnnouncement } from "./announcement.ts";
import { proposalStatus } from "./proposal-status.ts";
import type { TelegramProposal } from "./public.ts";

const ID = "a".repeat(32);
const NOW = new Date("2026-12-01T10:00:00Z");
const roster = { members: [{ id: "1", name: "Muriz Zone" }] };
const catalog = { dungeons: [{ id: "a", name: "Hall of Thanes" }] };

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

test("an active proposal lists the bookings and the free seats", () => {
  const message = announcement(
    proposal({
      participants: [{ participant_id: "p", nickname: "n", character_id: "1", role: "healer", confirmed_revision: 1 }],
    }),
    roster,
    catalog,
    "https://example.test/app/",
    NOW,
  );
  assert.equal(
    message.text,
    [
      "Hall of Thanes · 22 dicembre 2026, ore 21:00",
      "Muriz Zone si è prenotato come Healer. Da riconfermare dopo il cambio di istanza.",
      "4 posti liberi · 1 Tank · 3 DPS",
    ].join("\n"),
  );
  assert.deepEqual(message.reply_markup.inline_keyboard, [
    [{ text: "Apri e prenotati", url: `https://example.test/app/#calendar?proposal=${ID}` }],
  ]);
});

test("cancelled and expired proposals are reported without seat details", () => {
  assert.equal(
    announcement(proposal({ cancelled: 1 }), roster, catalog, undefined, NOW).text,
    "Hall of Thanes · 22 dicembre 2026, ore 21:00\nProposta annullata.",
  );
  assert.equal(
    announcement(proposal(), roster, catalog, undefined, new Date("2027-01-01T00:00:00Z")).text,
    "Hall of Thanes · 22 dicembre 2026, ore 21:00\nPartenza passata.",
  );
});

test("a vacancy names the seat role and strips control characters from the dungeon", () => {
  const message = vacancyAnnouncement(1, "Ha\u0001ll", "https://example.test/app/", ID);
  assert.equal(message.text, "Si \u00e8 liberato un posto Healer per Ha ll.");
  assert.equal(vacancyAnnouncement(0, "x", "b", ID).text, "Si \u00e8 liberato un posto Tank per x.");
  assert.equal(vacancyAnnouncement(4, "x", "b", ID).text, "Si \u00e8 liberato un posto DPS per x.");
});

test("status prefers cancellation, then the exact expiry", () => {
  const boundary = Date.parse("2026-12-22T21:00:00.000Z");
  assert.equal(proposalStatus(proposal(), new Date(boundary - 1)), "active");
  assert.equal(proposalStatus(proposal(), new Date(boundary)), "expired");
  assert.equal(proposalStatus(proposal({ cancelled: 1 }), new Date(boundary + 1)), "cancelled");
  assert.equal(proposalStatus(proposal({ is_current: 0 }), NOW), "cancelled");
  assert.equal(proposalStatus(null, NOW), "expired");
});
