import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeValue, loadOracle, type AuctionOracle } from "../golden/oracles.ts";
import Facade from "./auction.ts";

test("the test facade returns the same falsy values as the legacy house check", () => {
  const { houses } = loadOracle<AuctionOracle>("auction");
  assert.ok(houses.length >= 20);
  for (const { input, result } of houses)
    assert.ok(Object.is(Facade.house(decodeValue(input)), decodeValue(result)), JSON.stringify(input));
});
