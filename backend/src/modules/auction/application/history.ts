import { isFresh } from "../domain/freshness.ts";
import { historyPoints, type HistoryPoint } from "../domain/history.ts";
import { asRecord, isMarketHouse, stamp } from "../domain/item.ts";
import { BUDGET_MS, historyKey, MARKET, quoteKey } from "../domain/market.ts";
import type { Quote } from "../domain/quote.ts";
import type { AuctionDeps, Budget } from "./ports.ts";
import { fetchJson, verifyMarket } from "./provider.ts";

interface StoredHistory {
  source?: string;
  resolution?: string;
}

export interface HistoryView {
  item_id: number;
  market: number;
  house_id: number;
  metric: "min_unit";
  unit: "copper";
  resolution: string;
  source: string;
  points: HistoryPoint[];
  stale: boolean;
  from_cache: boolean;
  refresh_pending?: boolean;
}

export async function loadHistory(deps: AuctionDeps, id: number, now: Date, budget: Budget): Promise<HistoryView> {
  const { repository } = deps;
  const old = await repository.cached<StoredHistory>(historyKey(id));
  let failed = !!old?.failed,
    source = old?.data.source || "local",
    resolution = old?.data.resolution || "observation";
  if (!old || !isFresh(old, now)) {
    let points: HistoryPoint[] = [];
    try {
      await verifyMarket(deps, now, budget);
      const data = asRecord(
        await fetchJson(deps, `/v1/houses/${MARKET.house_key}/items/${id}/history?resolution=hour`, budget),
      );
      if (
        !isMarketHouse(data.house) ||
        asRecord(data.item).item_id !== id ||
        data.resolution !== "hour" ||
        !Array.isArray(data.points)
      )
        throw new Error("history_mismatch");
      points = historyPoints(data.points, deps.clock());
      source = "Forever AH";
      resolution = "hour";
      failed = false;
    } catch {
      failed = true;
    }
    const current = await repository.cached<Quote>(quoteKey(id));
    if (current && stamp(current.data.observed_at, deps.clock()) && ["listed", "empty"].includes(current.data.kind)) {
      const p = current.data;
      points.push({ observed_at: p.observed_at as string, copper: p.copper, quantity: p.quantity });
    }
    await repository.saveHistory({ itemId: id, points, source, resolution, failed, now });
  }
  return {
    item_id: id,
    market: MARKET.house_key,
    house_id: MARKET.house_id,
    metric: "min_unit",
    unit: "copper",
    resolution,
    source,
    points: await repository.historyPoints(id),
    stale: failed,
    from_cache: !!old && isFresh(old, now),
  };
}

export async function readStoredHistory(
  deps: AuctionDeps,
  id: number,
  now: Date,
  refresh: boolean,
): Promise<HistoryView | null> {
  const { repository } = deps;
  const stored = await repository.historyPoints(id);
  const old = await repository.cached<StoredHistory>(historyKey(id));
  if (!stored.length || refresh) return null;
  const stale = !isFresh(old, now) || !!old?.failed;
  let refreshPending = false;
  if (stale && deps.background && (await repository.claimHistoryRefresh(id, now))) {
    deps.background.waitUntil(loadHistory(deps, id, now, { deadline: deps.clock() + BUDGET_MS }).catch(() => {}));
    refreshPending = true;
  }
  return {
    item_id: id,
    market: MARKET.house_key,
    house_id: MARKET.house_id,
    metric: "min_unit",
    unit: "copper",
    source: old?.data.source || "local",
    resolution: old?.data.resolution || "observation",
    points: stored,
    stale,
    from_cache: true,
    refresh_pending: refreshPending,
  };
}
