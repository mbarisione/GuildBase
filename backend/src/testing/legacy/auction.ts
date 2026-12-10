import Auction from "../../../auction.mjs";
import type { LegacyEnv } from "../../bridges/legacy-env.ts";
import { legacyEnv } from "./legacy-core.ts";

type Budget = { deadline: number; cacheOnly?: boolean };

export default {
  house: (house: unknown) => Auction.house(house),
  quote: (row: unknown) => Auction.quote(row),
  historyPoints: (rows: unknown) => Auction.historyPoints(rows),
  history: (env: LegacyEnv, id: number, now: Date, budget: Budget) => Auction.history(legacyEnv(env), id, now, budget),
  prices: (env: LegacyEnv, items: unknown[], now: Date, budget: Budget) =>
    Auction.prices(legacyEnv(env), items, now, budget),
};
