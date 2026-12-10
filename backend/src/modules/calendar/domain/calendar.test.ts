import assert from "node:assert/strict";
import { test } from "node:test";
import * as legacy from "../../../../calendar.mjs";
import { agendaDays, agendaSlots, bookingCutoff, departureExpiry, romeParts, romeStart } from "./calendar.ts";

const DST_TRANSITIONS = [
  "2025-03-30T01:00:00Z",
  "2025-10-26T01:00:00Z",
  "2026-03-29T01:00:00Z",
  "2026-10-25T01:00:00Z",
  "2027-03-28T01:00:00Z",
  "2027-10-31T01:00:00Z",
];

function samples(): Date[] {
  const stamps: number[] = [];
  const start = Date.parse("2025-01-01T00:00:00Z");
  const end = Date.parse("2027-12-31T23:59:59Z");
  for (let at = start; at < end; at += 29 * 3_600_000 + 11 * 60_000 + 7_000) stamps.push(at);
  for (const transition of DST_TRANSITIONS) {
    const center = Date.parse(transition);
    for (let offset = -2 * 3_600_000; offset <= 2 * 3_600_000; offset += 120_000) stamps.push(center + offset);
  }
  for (let day = Date.parse("2026-03-26T00:00:00Z"); day < Date.parse("2026-04-02T00:00:00Z"); day += 86_400_000)
    for (const hour of [19, 20, 21, 22, 23])
      for (const jitter of [-1, 0, 1]) stamps.push(day + hour * 3_600_000 + jitter);
  return stamps.map((stamp) => new Date(stamp));
}

test("fourteen daily slots replace each expired departure at the exact boundary", () => {
  for (const boundary of [
    "2026-12-02T21:00:00Z",
    "2026-12-02T23:00:00Z",
    "2026-03-28T23:00:00Z",
    "2026-10-24T22:00:00Z",
  ]) {
    const at = new Date(boundary);
    const before = agendaSlots(new Date(at.getTime() - 1));
    const after = agendaSlots(at);
    assert.equal(before.length, 14);
    assert.equal(after.length, 14);
    assert.deepEqual(after.slice(0, 13), before.slice(1));
    assert.equal(Date.parse(before[0]!.starts_at) + 3_600_000, at.getTime());
  }
});

test("Rome start resolves the DST gap and the repeated hour", () => {
  assert.equal(romeStart("2026-03-29", 21), "2026-03-29T19:00:00.000Z");
  assert.equal(romeStart("2026-10-25", 23), "2026-10-25T22:00:00.000Z");
  assert.equal(romeStart("2026-12-05", 0), "2026-12-04T23:00:00.000Z");
});

test("date proposals expire at the following Rome midnight on 23-hour and 25-hour days", () => {
  for (const [stamp, hours] of [
    ["2026-03-28T23:30:00Z", 23],
    ["2026-10-24T22:30:00Z", 25],
  ] as const) {
    const days = agendaDays(new Date(stamp));
    assert.equal(days.length, 7);
    assert.equal((Date.parse(days[0]!.expires_at) - Date.parse(days[0]!.starts_at)) / 3_600_000, hours);
  }
});

test("booking cutoff and departure expiry are exactly one hour", () => {
  assert.equal(bookingCutoff(new Date("2026-12-05T20:00:00Z")), "2026-12-05T19:00:00.000Z");
  assert.equal(departureExpiry("2026-12-05T20:00:00.000Z"), "2026-12-05T21:00:00.000Z");
});

test("TypeScript calendar equals calendar.mjs over years of timestamps including DST boundaries", () => {
  const stamps = samples();
  assert.ok(stamps.length > 1_500);
  for (const now of stamps) {
    assert.deepEqual(romeParts(now), legacy.romeParts(now), now.toISOString());
    assert.deepEqual(agendaSlots(now), legacy.agendaSlots(now), now.toISOString());
    assert.deepEqual(agendaDays(now), legacy.agendaDays(now), now.toISOString());
    assert.equal(bookingCutoff(now), legacy.bookingCutoff(now));
    assert.equal(departureExpiry(now.toISOString()), legacy.departureExpiry(now.toISOString()));
  }
  for (const date of ["2025-03-30", "2025-10-26", "2026-03-29", "2026-10-25", "2027-03-28", "2027-10-31", "2026-12-05"])
    for (let hour = 0; hour < 24; hour++)
      assert.equal(romeStart(date, hour), legacy.romeStart(date, hour), `${date} ${hour}`);
});
