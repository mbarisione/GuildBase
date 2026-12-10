import assert from "node:assert/strict";
import { test } from "node:test";
import Legacy from "../../../../auction.mjs";
import Facade from "../../../testing/legacy/auction.ts";
import { isMarketHouse, parseItem, stamp, validId, whole } from "./item.ts";

const HOUSE = { house_key: 18, house_id: 110, region: "eu", house_type: "real", name: "Alliance Auction House" };

test("item ids are positive 31-bit safe integers", () => {
  for (const id of [1, 2, 17056, 2147483647]) assert.equal(validId(id), true, String(id));
  for (const id of [0, -1, 1.5, 2147483648, NaN, Infinity, "5", null, undefined, 2 ** 53])
    assert.equal(validId(id), false, String(id));
});

test("whole accepts only non-negative safe integers", () => {
  for (const value of [0, 1, 99999]) assert.equal(whole(value), true);
  for (const value of [-1, 0.5, NaN, "1", null, undefined, 2 ** 53]) assert.equal(whole(value), false);
});

test("a timestamp may be at most five minutes in the future", () => {
  const nowMs = Date.parse("2026-12-05T20:00:00Z");
  assert.equal(stamp("2026-12-05T20:05:00Z", nowMs), true);
  assert.equal(stamp("2026-12-05T20:05:00.001Z", nowMs), false);
  assert.equal(stamp("2020-01-01T00:00:00Z", nowMs), true);
  for (const value of ["", "nope", 5, null, undefined, {}]) assert.equal(stamp(value, nowMs), false);
});

test("items need a valid id and a name of one to two hundred characters", () => {
  assert.deepEqual(parseItem({ item_id: 7, name: "Linen Cloth" }), { id: 7, name: "Linen Cloth", has_icon: false });
  assert.deepEqual(parseItem({ item_id: 7, name: "x", has_icon: true }), { id: 7, name: "x", has_icon: true });
  assert.equal(parseItem({ item_id: 7, name: "x", has_icon: "yes" })?.has_icon, false);
  assert.equal(parseItem({ item_id: 7, name: "n".repeat(200) })?.name.length, 200);
  for (const raw of [
    null,
    undefined,
    "text",
    5,
    [],
    {},
    { item_id: 0, name: "x" },
    { item_id: 7, name: "" },
    { item_id: 7, name: "n".repeat(201) },
    { item_id: 7, name: 5 },
    { item_id: "7", name: "x" },
  ])
    assert.equal(parseItem(raw), null, JSON.stringify(raw));
});

test("only the pinned Alliance house passes verification", () => {
  assert.equal(isMarketHouse(HOUSE), true);
  for (const patch of [
    { house_key: 33 },
    { house_id: 0 },
    { region: "us" },
    { house_type: "unified" },
    { name: "Horde Auction House" },
  ])
    assert.equal(isMarketHouse({ ...HOUSE, ...patch }), false, JSON.stringify(patch));
  for (const value of [null, undefined, "house", 18, []]) assert.equal(isMarketHouse(value), false);
});

test("parsing items and houses agrees with the legacy implementation", () => {
  const inputs: unknown[] = [
    { item_id: 7, name: "x" },
    { item_id: 7, name: "x", has_icon: true },
    { item_id: -7, name: "x" },
    { item_id: 7.5, name: "x" },
    { item_id: 7 },
    { name: "x" },
    "text",
    42,
    [],
    {},
    HOUSE,
    { ...HOUSE, house_key: 1 },
  ];
  for (const input of inputs) {
    assert.equal(isMarketHouse(input), !!Legacy.house(input), JSON.stringify(input));
  }
});

test("the test facade returns the same falsy values as the legacy house check", () => {
  for (const value of [null, undefined, 0, "", false, NaN, HOUSE, { ...HOUSE, house_key: 1 }, "text", 18, []])
    assert.equal(Facade.house(value), Legacy.house(value), String(JSON.stringify(value)));
});
