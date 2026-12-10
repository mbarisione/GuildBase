import assert from "node:assert/strict";
import { test } from "node:test";
import { dayDates, loadOracle, slotLabels, type CalendarOracle } from "../../../testing/golden/oracles.ts";
import { agendaDays, agendaSlots, bookingCutoff, departureExpiry, romeParts, romeStart } from "./calendar.ts";

const oracle = loadOracle<CalendarOracle>("calendar");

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

test("the frozen old outputs cover every Rome DST transition from 2026 to 2036", () => {
  assert.equal(oracle.transitions.length, 22);
  const sampled = new Set(oracle.samples.map((sample) => Date.parse(sample.at)));
  for (const transition of oracle.transitions) {
    const at = Date.parse(transition);
    for (const offset of [-60_000, 0, 60_000]) assert.ok(sampled.has(at + offset), `${transition} ${offset}`);
  }
  assert.ok(oracle.samples.length > 6_000);
});

test("the frozen old outputs cover every year rollover from 2026/27 to 2036/37 at every Rome hour", () => {
  const seen = new Set(oracle.samples.map((sample) => sample.rome.slice(0, 13)));
  for (let year = 2026; year <= 2036; year++)
    for (const [date, label] of [
      [`${year}-12-31`, "31 December"],
      [`${year + 1}-01-01`, "1 January"],
    ] as const)
      for (let hour = 0; hour < 24; hour++) {
        const key = `${date}T${String(hour).padStart(2, "0")}`;
        assert.ok(seen.has(key), `${label} ${year}: no sample at Rome ${key}`);
      }
  const rolled = oracle.samples.filter((sample) => /^20\d\d-(12-3[01]|01-0[12])T/.test(sample.rome));
  assert.ok(rolled.length > 11 * 96, String(rolled.length));
});

test("the frozen old outputs include daytime samples in every year of the 2026-2028 stride", () => {
  const detailed = oracle.samples.filter((sample) => sample.cutoff !== undefined);
  for (const year of ["2026", "2027", "2028"]) {
    const hours = new Map<string, number>();
    for (const sample of detailed)
      if (sample.rome.startsWith(year))
        hours.set(sample.rome.slice(11, 13), (hours.get(sample.rome.slice(11, 13)) ?? 0) + 1);
    for (let hour = 6; hour <= 18; hour++)
      assert.ok((hours.get(String(hour).padStart(2, "0")) ?? 0) >= 5, `${year}: too few samples at Rome hour ${hour}`);
  }
});

test("TypeScript calendar equals the frozen outputs of the old calendar over DST transitions, year rollovers and the 2026-2028 stride", () => {
  for (const sample of oracle.samples) {
    const now = new Date(sample.at);
    const rome = romeParts(now);
    assert.equal(
      `${rome.year}-${rome.month}-${rome.day}T${rome.hour}:${rome.minute}:${rome.second}`,
      sample.rome,
      sample.at,
    );
    assert.deepEqual(Object.keys(rome).sort(), ["day", "hour", "minute", "month", "second", "year"]);
    assert.deepEqual(
      agendaSlots(now),
      slotLabels(sample.slot).map((slot) => {
        const starts_at = oracle.slotStarts[slot] as string;
        return { slot, starts_at, expires_at: new Date(Date.parse(starts_at) + 3_600_000).toISOString() };
      }),
      sample.at,
    );
    assert.deepEqual(
      agendaDays(now),
      dayDates(sample.day).map((date) => {
        const [starts_at, expires_at] = oracle.dayBounds[date] as [string, string];
        return { date, starts_at, expires_at };
      }),
      sample.at,
    );
    if (sample.cutoff !== undefined) assert.equal(bookingCutoff(now), sample.cutoff, sample.at);
    if (sample.expiry !== undefined) assert.equal(departureExpiry(sample.at), sample.expiry, sample.at);
  }
  assert.ok(oracle.samples.filter((sample) => sample.cutoff !== undefined).length > 2_000);
});

test("Rome start equals the frozen old values for every hour around every DST transition", () => {
  const dates = Object.keys(oracle.romeStart);
  assert.ok(dates.length > 150);
  for (const date of dates) {
    const expected = oracle.romeStart[date] as string[];
    assert.equal(expected.length, 24);
    for (let hour = 0; hour < 24; hour++) assert.equal(romeStart(date, hour), expected[hour], `${date} ${hour}`);
  }
});
