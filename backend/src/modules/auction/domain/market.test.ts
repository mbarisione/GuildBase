import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOracle, type AuctionOracle } from "../../../testing/golden/oracles.ts";
import { historyKey, iconKey, MARKET, quoteKey, quoteRefreshKey, searchKey } from "./market.ts";

test("the pinned market equals the legacy configuration byte for byte", () => {
  assert.deepEqual({ ...MARKET }, loadOracle<AuctionOracle>("auction").market);
  assert.equal(Object.isFrozen(MARKET), true);
});

test("cache keys keep the stored format", () => {
  assert.equal(quoteKey(17056), "quote:18:17056");
  assert.equal(quoteRefreshKey(17056), "refresh:quote:18:17056");
  assert.equal(historyKey(7), "history:18:7:min_unit");
  assert.equal(iconKey(3), "icon:3");
  assert.equal(searchKey("Light FEA"), "search:light fea");
});
