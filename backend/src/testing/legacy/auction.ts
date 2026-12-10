import type { LegacyEnv } from "../../bridges/legacy-env.ts";
import { loadHistory } from "../../modules/auction/application/history.ts";
import { loadPrices } from "../../modules/auction/application/prices.ts";
import type { Budget } from "../../modules/auction/application/ports.ts";
import { historyPoints } from "../../modules/auction/domain/history.ts";
import { isMarketHouse, type PriceItem } from "../../modules/auction/domain/item.ts";
import { parseQuote } from "../../modules/auction/domain/quote.ts";
import { createAuctionDeps } from "../../modules/auction/module.ts";
import { legacyCore } from "./legacy-core.ts";

const deps = (env: LegacyEnv) => createAuctionDeps(legacyCore(env));

export default {
  house: (house: unknown) => (house ? isMarketHouse(house) : house),
  quote: (row: unknown) => parseQuote(row, Date.now()),
  historyPoints: (rows: unknown) => historyPoints(rows, Date.now()),
  history: (env: LegacyEnv, id: number, now: Date, budget: Budget) => loadHistory(deps(env), id, now, budget),
  prices: (env: LegacyEnv, items: PriceItem[], now: Date, budget: Budget) => loadPrices(deps(env), items, now, budget),
};
