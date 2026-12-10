import assert from "node:assert/strict";
import { test } from "node:test";
import Legacy from "../../../../auction.mjs";
import { isFresh, isIconExpired } from "./freshness.ts";
import {
  confirmsEmpty,
  emptyQuote,
  needsConfirmation,
  parseQuote,
  presentQuote,
  quoteStatus,
  settleQuote,
  unknownQuote,
  type Quote,
  type StoredQuote,
} from "./quote.ts";

const NOW = new Date("2026-12-05T20:00:00Z");
const NOW_MS = NOW.getTime();
const ts = (offsetMs: number) => new Date(NOW_MS + offsetMs).toISOString();
const row = (current: Record<string, unknown>, item: unknown = { item_id: 5, name: "Light Feather" }) => ({
  item,
  current,
});
const item = { id: 5, name: "Light Feather" };
const listed = (price: number, at: number): Quote => ({
  ...item,
  has_icon: false,
  copper: price,
  quantity: 10,
  observed_at: ts(at),
  kind: "listed",
});

test("a listing keeps integer copper and distinguishes empty from unknown", () => {
  assert.deepEqual(parseQuote(row({ ts: ts(0), min_unit: 282, quantity: 3420 }), NOW_MS), {
    id: 5,
    name: "Light Feather",
    has_icon: false,
    copper: 282,
    quantity: 3420,
    observed_at: ts(0),
    kind: "listed",
  });
  assert.equal(parseQuote(row({ ts: ts(0), min_unit: 282, quantity: 0 }), NOW_MS)?.kind, "empty");
  assert.equal(parseQuote(row({ ts: ts(0), min_unit: 282, quantity: 0 }), NOW_MS)?.copper, null);
  assert.equal(parseQuote(row({ ts: ts(0), min_unit: 282, quantity: null }), NOW_MS)?.kind, "listed");
  assert.equal(parseQuote(row({ ts: ts(0), quantity: 5 }), NOW_MS)?.kind, "unknown");
  assert.equal(parseQuote(row({ ts: ts(0), min_unit: 0, quantity: 5 }), NOW_MS)?.copper, null);
  assert.equal(parseQuote(row({ ts: ts(0), min_unit: 1.5, quantity: 5 }), NOW_MS)?.copper, null);
  assert.equal(parseQuote(row({ ts: ts(0), min_unit: 10, quantity: -1 }), NOW_MS)?.quantity, null);
});

test("quotes with a bad item, no current data or an invalid or future stamp are dropped", () => {
  assert.equal(parseQuote(row({ ts: ts(301_000), min_unit: 1, quantity: 1 }), NOW_MS), null);
  assert.equal(parseQuote(row({ ts: ts(299_000), min_unit: 1, quantity: 1 }), NOW_MS)?.kind, "listed");
  for (const value of [
    null,
    undefined,
    "x",
    5,
    {},
    { item },
    { current: {} },
    row({ ts: "bad" }),
    row({ ts: ts(0) }, null),
  ])
    assert.equal(parseQuote(value, NOW_MS), null, JSON.stringify(value));
  assert.equal(parseQuote({ item: { item_id: 5, name: "x" }, current: 5 }, NOW_MS), null);
});

test("quote parsing agrees with the legacy implementation", () => {
  const nowIso = new Date().toISOString();
  const inputs: unknown[] = [
    row({ ts: nowIso, min_unit: 100, quantity: null }),
    row({ ts: nowIso, min_unit: 100, quantity: 0 }),
    row({ ts: nowIso, min_unit: 1.5, quantity: 3 }),
    row({ ts: nowIso, quantity: 3 }),
    row({ ts: "2000-01-01T00:00:00+02:00", min_unit: 9, quantity: 1 }),
    row({ ts: "never" }),
    row({ ts: nowIso, min_unit: 9, quantity: 1 }, { item_id: 5, name: "" }),
    row({ ts: nowIso, min_unit: 9, quantity: 1 }, { item_id: 5, name: "x", has_icon: true }),
    null,
    {},
  ];
  for (const input of inputs)
    assert.deepEqual(parseQuote(input, Date.now()), Legacy.quote(input), JSON.stringify(input));
});

test("freshness is fifteen minutes for good rows and one minute for failed ones", () => {
  const at = (ageMs: number, failed: number) => ({ checked_at: ts(-ageMs), failed });
  assert.equal(isFresh(at(899_999, 0), NOW), true);
  assert.equal(isFresh(at(900_000, 0), NOW), false);
  assert.equal(isFresh(at(900_000, 2), NOW), false);
  assert.equal(isFresh(at(899_999, 2), NOW), true);
  assert.equal(isFresh(at(59_999, 1), NOW), true);
  assert.equal(isFresh(at(60_000, 1), NOW), false);
  assert.equal(isFresh(null, NOW), false);
  assert.equal(isFresh(undefined, NOW), false);
});

test("icons expire after seven days, or one minute when the lookup failed", () => {
  const at = (ageMs: number, failed: number) => ({ checked_at: ts(-ageMs), failed });
  assert.equal(isIconExpired(at(7 * 86_400_000, 0), NOW), false);
  assert.equal(isIconExpired(at(7 * 86_400_000 + 1, 0), NOW), true);
  assert.equal(isIconExpired(at(60_000, 1), NOW), false);
  assert.equal(isIconExpired(at(60_001, 1), NOW), true);
});

test("an empty confirmation needs a stamp, zero totals and no rows", () => {
  const body = { as_of: ts(0), total_quantity: 0, total_auctions: 0, rows: [] };
  assert.equal(confirmsEmpty(body, NOW_MS), true);
  for (const patch of [
    { as_of: ts(400_000) },
    { as_of: "x" },
    { total_quantity: null },
    { total_quantity: 1 },
    { total_auctions: 1 },
    { rows: [{}] },
    { rows: null },
  ])
    assert.equal(confirmsEmpty({ ...body, ...patch }, NOW_MS), false, JSON.stringify(patch));
  assert.equal(confirmsEmpty(null, NOW_MS), false);
  assert.deepEqual(emptyQuote(item, "2026-12-05T21:00:00+01:00"), {
    ...item,
    copper: null,
    quantity: 0,
    observed_at: ts(0),
    kind: "empty",
  });
});

test("a missing or older row needs confirmation, a current one does not", () => {
  assert.equal(needsConfirmation(undefined, ts(0)), true);
  assert.equal(needsConfirmation(listed(10, -1), ts(0)), true);
  assert.equal(needsConfirmation(listed(10, 0), ts(0)), false);
  assert.equal(needsConfirmation(listed(10, 1), ts(0)), false);
});

test("a missing quote keeps the previous value as failed, or becomes unknown", () => {
  const previous = listed(282, -1000);
  assert.deepEqual(settleQuote(item, undefined, previous, ts(0)), { value: previous, failed: true });
  const fallback = settleQuote(item, undefined, undefined, ts(0));
  assert.deepEqual(fallback, { value: unknownQuote(item), failed: true });
  assert.equal(quoteStatus(fallback), 1);
});

test("an unknown quote never replaces a known price", () => {
  const previous = listed(282, -1000);
  const unknown: Quote = { ...unknownQuote(item), observed_at: ts(0) };
  assert.deepEqual(settleQuote(item, unknown, previous, ts(0)), { value: previous, failed: true });
  const fresh = settleQuote(item, unknown, { ...unknownQuote(item) }, ts(0));
  assert.equal(fresh.failed, false);
  assert.equal(fresh.value.kind, "unknown");
});

test("a newer observation replaces the previous value and an unchanged one does not advance time", () => {
  const previous = listed(282, -60_000);
  const newer = settleQuote(item, listed(300, 0), previous, ts(0));
  assert.equal(newer.value.copper, 300);
  assert.equal(newer.value.source_older, false);
  assert.equal(quoteStatus(newer), 0);
  const unchanged = settleQuote(item, { ...listed(999, -60_000) }, previous, ts(-60_000));
  assert.equal(unchanged.value.copper, 282);
  assert.equal(unchanged.value.observed_at, previous.observed_at);
  assert.equal(unchanged.value.source_older, false);
  const older = settleQuote(item, listed(999, -120_000), previous, ts(-120_000));
  assert.equal(older.value.copper, 282);
});

test("a row older than the source snapshot is flagged and stored with status two", () => {
  const decision = settleQuote(item, listed(300, -1000), undefined, ts(0));
  assert.equal(decision.value.source_older, true);
  assert.equal(quoteStatus(decision), 2);
  const kept = settleQuote(item, listed(300, -2000), { ...listed(280, -1000), source_older: true }, ts(0));
  assert.equal(kept.value.source_older, true);
  assert.equal(kept.value.copper, 280);
});

test("presenting a quote reports cache, refresh, staleness and failure state", () => {
  const flags = { cacheOnly: false, expired: false, fetched: false };
  const entry = (value: Quote, ageMs: number, failed = 0): StoredQuote => ({
    data: value,
    checked_at: ts(-ageMs),
    failed,
  });
  const good = presentQuote(item, entry(listed(10, -1000), 1000), flags, NOW);
  assert.deepEqual(
    { ...good },
    {
      ...listed(10, -1000),
      has_icon: false,
      from_cache: true,
      needs_refresh: false,
      refresh_pending: false,
      stale: false,
      lookup_failed: false,
      checked_at: ts(-1000),
    },
  );
  const failed = presentQuote(item, entry(listed(10, -1000), 1_000_000, 1), { ...flags, expired: true }, NOW);
  assert.equal(failed.lookup_failed, true);
  assert.equal(failed.stale, true);
  assert.equal(failed.needs_refresh, true);
  assert.equal(failed.refresh_pending, true);
  assert.equal(
    presentQuote(item, entry(listed(10, -1000), 1_000_000, 1), { ...flags, expired: true, cacheOnly: true }, NOW)
      .refresh_pending,
    false,
  );
  assert.equal(
    presentQuote(item, entry(listed(10, -1000), 1_000_000, 1), { ...flags, expired: true, fetched: true }, NOW)
      .refresh_pending,
    false,
  );
  assert.equal(
    presentQuote(item, entry(listed(10, -1000), 1_000_000, 1), { ...flags, fetched: true }, NOW).from_cache,
    false,
  );
  assert.equal(presentQuote(item, entry(listed(10, -91 * 60_000), 1000), flags, NOW).stale, true);
  assert.equal(presentQuote(item, entry(listed(10, -90 * 60_000), 1000), flags, NOW).stale, false);
  assert.equal(presentQuote(item, entry({ ...listed(10, -10), source_older: true }, 1000), flags, NOW).stale, true);
  assert.equal(presentQuote(item, entry(listed(10, -10), 1000, 2), flags, NOW).stale, true);
});

test("a missing row presents an unknown, stale, uncached quote with a null icon flag", () => {
  const view = presentQuote(
    { id: 9, name: "Item #9" },
    undefined,
    { cacheOnly: false, expired: true, fetched: false },
    NOW,
  );
  assert.deepEqual(
    { ...view },
    {
      id: 9,
      name: "Item #9",
      copper: null,
      quantity: null,
      observed_at: null,
      kind: "unknown",
      has_icon: null,
      from_cache: true,
      needs_refresh: true,
      refresh_pending: true,
      stale: true,
      lookup_failed: false,
      checked_at: null,
    },
  );
  assert.equal(
    presentQuote(
      { id: 9, name: "x", has_icon: true },
      undefined,
      { cacheOnly: true, expired: false, fetched: false },
      NOW,
    ).has_icon,
    true,
  );
});
