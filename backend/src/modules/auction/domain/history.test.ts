import assert from "node:assert/strict";
import { test } from "node:test";
import Legacy from "../../../../auction.mjs";
import { historyPoints } from "./history.ts";

const NOW = Date.parse("2026-12-05T20:00:00Z");
const hour = (n: number) => new Date(Date.parse("2026-12-01T00:00:00Z") + n * 3_600_000).toISOString();

test("points are deduplicated by timestamp, sorted and trimmed to thirty", () => {
  const points = Array.from({ length: 45 }, (_, n) => ({ ts: hour(44 - n), min_unit: 100 + n, quantity: n }));
  const result = historyPoints([...points, { ts: hour(0), min_unit: 5, quantity: 9 }], NOW);
  assert.equal(result.length, 30);
  assert.equal(result[0]?.observed_at, hour(15));
  assert.equal(result.at(-1)?.observed_at, hour(44));
  assert.deepEqual(
    historyPoints(
      [
        { ts: hour(1), min_unit: 1, quantity: 1 },
        { ts: hour(1), min_unit: 2, quantity: 2 },
      ],
      NOW,
    ),
    [{ observed_at: hour(1), copper: 2, quantity: 2 }],
  );
});

test("zero quantity clears the price and unknown quantities stay null", () => {
  assert.deepEqual(historyPoints([{ ts: hour(1), min_unit: 100, quantity: 0 }], NOW), [
    { observed_at: hour(1), copper: null, quantity: 0 },
  ]);
  assert.deepEqual(historyPoints([{ ts: hour(1), quantity: 1 }], NOW), [
    { observed_at: hour(1), copper: null, quantity: 1 },
  ]);
  assert.deepEqual(historyPoints([{ ts: hour(1), min_unit: 12, quantity: null }], NOW), [
    { observed_at: hour(1), copper: 12, quantity: null },
  ]);
  assert.deepEqual(historyPoints([{ ts: hour(1), min_unit: 1.5, quantity: -2 }], NOW), [
    { observed_at: hour(1), copper: null, quantity: null },
  ]);
  assert.equal(historyPoints([{ ts: hour(1), min_unit: 0, quantity: 3 }], NOW)[0]?.copper, null);
});

test("timestamps are normalised and the future is rejected", () => {
  assert.equal(
    historyPoints([{ ts: "2026-12-01T00:00:00+01:00", quantity: 1 }], NOW)[0]?.observed_at,
    "2026-11-30T23:00:00.000Z",
  );
  assert.deepEqual(historyPoints([{ ts: "2026-12-05T20:06:00Z", quantity: 1 }], NOW), []);
  assert.equal(historyPoints([{ ts: "2026-12-05T20:04:00Z", quantity: 1 }], NOW).length, 1);
});

test("only the first two thousand source points are read and bad input is ignored", () => {
  const many = Array.from({ length: 2005 }, (_, n) => (n < 2000 ? { ts: "bad" } : { ts: hour(1), quantity: 1 }));
  assert.deepEqual(historyPoints(many, NOW), []);
  for (const input of [null, undefined, "x", 5, {}, [null, 1, "a", [], {}]])
    assert.deepEqual(historyPoints(input, NOW), []);
});

test("normalisation agrees with the legacy implementation", () => {
  const inputs: unknown[] = [
    [
      { ts: hour(3), min_unit: 10, quantity: 2 },
      { ts: hour(1), min_unit: 0, quantity: 2 },
      { ts: hour(3), min_unit: 11, quantity: 0 },
    ],
    [{ ts: "2026-01-01T00:00:00Z", min_unit: 100, quantity: 0 }],
    [{ ts: "2026-01-01T00:00:00Z", quantity: 1 }],
    [{ ts: "garbage" }, null, { ts: hour(2), min_unit: 2 ** 53, quantity: 4 }],
    Array.from({ length: 70 }, (_, n) => ({ ts: hour(n), min_unit: n, quantity: n % 3 })),
  ];
  for (const input of inputs) assert.deepEqual(historyPoints(input, Date.now()), Legacy.historyPoints(input));
});
