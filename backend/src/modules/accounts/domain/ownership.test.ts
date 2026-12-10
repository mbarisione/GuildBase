import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError } from "../../../shared/domain/app-error.ts";
import {
  currentRoster,
  describeDiscovery,
  expireOwnership,
  ownershipIsFresh,
  readProfile,
  rosterIds,
  verifiedCharacterIds,
} from "./ownership.ts";

const DAY = 86_400_000;
const NOW = new Date("2026-12-05T20:00:00.000Z");
const iso = (offset: number) => new Date(NOW.getTime() + offset).toISOString();

test("only members seen in the latest successful roster refresh count", () => {
  const stamp = iso(-1000);
  const roster = currentRoster(
    {
      last_success_at: stamp,
      note: "kept",
      members: [
        { id: "current", freshness: { roster: stamp } },
        { id: "former", freshness: { roster: "2026-01-01T00:00:00Z" } },
        { id: "unknown", freshness: {} },
        { id: "bare" },
      ],
    },
    NOW.getTime(),
  );
  assert.deepEqual(
    roster.members.map((member) => member.id),
    ["current"],
  );
  assert.equal((roster as { note?: string }).note, "kept");
  assert.deepEqual([...rosterIds(roster)], ["current"]);
});

test("a roster that is missing, unparseable or older than 30 days is a 503", () => {
  const stale = (data: Parameters<typeof currentRoster>[0], now = NOW.getTime()) =>
    assert.throws(
      () => currentRoster(data, now),
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 503 &&
        error.message === "Roster non aggiornato per verificare le associazioni.",
    );
  stale({});
  stale({ members: [] });
  stale({ members: [], last_success_at: "not a date" });
  stale({ members: [], last_success_at: iso(-30 * DAY - 1) });
  assert.deepEqual(currentRoster({ members: [], last_success_at: iso(-30 * DAY) }, NOW.getTime()).members, []);
});

test("a recent attempt is kept for five minutes and a valid one for an hour", () => {
  const seen = (offset: number, outcome: string) => ({ outcome, observed_at: iso(offset) });
  assert.equal(ownershipIsFresh(null, NOW), false);
  assert.equal(ownershipIsFresh(seen(-299_000, "failed"), NOW), true);
  assert.equal(ownershipIsFresh(seen(-301_000, "failed"), NOW), false);
  assert.equal(ownershipIsFresh(seen(-300_000, "failed"), NOW), false);
  for (const outcome of ["ok", "empty", "partial"]) {
    assert.equal(ownershipIsFresh(seen(-3_599_000, outcome), NOW), true, outcome);
    assert.equal(ownershipIsFresh(seen(-3_601_000, outcome), NOW), false, outcome);
  }
  assert.equal(ownershipIsFresh(seen(-3_599_000, "unavailable"), NOW), false);
});

test("a verification becomes expired exactly one day after it was last valid", () => {
  const status = (lastValid: string | null) => ({
    outcome: "ok",
    message: "fine",
    last_valid_at: lastValid,
    endpoint: "e",
  });
  assert.deepEqual(expireOwnership(status(iso(-DAY)), NOW), {
    outcome: "expired",
    message: "La verifica della proprietà è scaduta. Ricollega Battle.net prima di prenotare.",
    last_valid_at: iso(-DAY),
    endpoint: "e",
  });
  assert.equal(expireOwnership(status(iso(-DAY + 1)), NOW)?.outcome, "ok");
  assert.equal(expireOwnership(status(null), NOW)?.outcome, "ok");
  assert.equal(expireOwnership(null, NOW), null);
});

const profile = (accounts: unknown, self?: unknown) => ({
  wow_accounts: accounts,
  ...(self === undefined ? {} : { _links: { self: { href: self } } }),
});

test("a profile without a usable account list is rejected before anything is attributed", () => {
  for (const data of [{}, profile("x"), profile([null]), profile([1]), profile([[], "x"])])
    assert.deepEqual(readProfile(data), {
      kind: "rejected",
      message: "Identità verificata; il profilo Forever non espone un elenco di account utilizzabile.",
    });
});

test("the self link must confirm the Forever EU namespace on the Blizzard API origin", () => {
  const good = "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US";
  assert.equal(readProfile(profile([], good)).kind, "usable");
  assert.equal(readProfile(profile([])).kind, "usable");
  for (const href of [
    "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-eu",
    "https://us.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu",
    "http://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu",
    "not a url",
    5,
  ])
    assert.deepEqual(readProfile(profile([], href)), {
      kind: "rejected",
      message: "La risposta non conferma il namespace Forever EU. Nessuna proprietà è stata attribuita.",
    });
});

test("character identifiers must be digits, as numbers or strings", () => {
  const invalid = {
    kind: "rejected",
    message: "Identità verificata; identificatori dei personaggi non validi nella risposta Forever.",
  };
  assert.deepEqual(readProfile(profile([{ characters: [{ id: "12a" }] }])), invalid);
  assert.deepEqual(readProfile(profile([{ characters: [{ id: null }] }])), invalid);
  assert.deepEqual(readProfile(profile([{ characters: [null] }])), invalid);
  assert.deepEqual(readProfile(profile([{ characters: [{ id: "1" }, { id: -2 }] }])), invalid);
  assert.deepEqual(readProfile(profile([{ characters: [{ id: 12 }, { id: "34" }] }])), {
    kind: "usable",
    characters: [{ id: 12 }, { id: "34" }],
    complete: true,
  });
});

test("a profile is complete only when every account lists its characters", () => {
  const reading = readProfile(profile([{ characters: [{ id: "1" }] }, { id: 9 }]));
  assert.deepEqual(reading, { kind: "usable", characters: [{ id: "1" }], complete: false });
  assert.deepEqual(readProfile(profile([])), { kind: "usable", characters: [], complete: true });
});

test("verified identifiers are the distinct guild members among the characters, as strings", () => {
  const guild = new Set(["1", "2"]);
  assert.deepEqual(verifiedCharacterIds([{ id: 1 }, { id: "1" }, { id: "3" }, { id: "2" }], guild), ["1", "2"]);
  assert.deepEqual(verifiedCharacterIds([], guild), []);
});

test("discovery outcomes distinguish verified, empty, none-in-guild and partial results", () => {
  assert.deepEqual(describeDiscovery(true, 3, 2), {
    outcome: "ok",
    message: "Proprietà verificata tramite il profilo account Forever EU.",
  });
  assert.deepEqual(describeDiscovery(true, 3, 0), {
    outcome: "ok",
    message: "Accesso riuscito; nessun personaggio verificato del roster in questa risposta.",
  });
  assert.equal(describeDiscovery(true, 0, 0).outcome, "empty");
  assert.deepEqual(describeDiscovery(false, 1, 1), {
    outcome: "partial",
    message: "Risposta Forever incompleta: verificate solo le corrispondenze esplicite.",
  });
});
