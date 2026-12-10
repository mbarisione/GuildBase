import type { LegacyContext, LegacyEnv } from "./src/bridges/legacy-env.ts";

declare const Auction: {
  route(request: Request, env: LegacyEnv, now?: Date, ctx?: LegacyContext | null): Promise<Response | null>;
  cleanup(env: LegacyEnv, now: Date): Promise<void>;
  quote(row: unknown): unknown;
  house(house: unknown): boolean;
  historyPoints(rows: unknown): unknown;
  history(env: LegacyEnv, id: number, now: Date, budget: { deadline: number; cacheOnly?: boolean }): Promise<unknown>;
  prices(
    env: LegacyEnv,
    items: unknown[],
    now: Date,
    budget: { deadline: number; cacheOnly?: boolean },
  ): Promise<unknown[]>;
};
export default Auction;
