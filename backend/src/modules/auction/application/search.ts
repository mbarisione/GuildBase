import { AppError } from "../../../shared/domain/app-error.ts";
import { isFresh } from "../domain/freshness.ts";
import { parseItem, type MarketItem, type PriceItem } from "../domain/item.ts";
import { itemKey, MAX_SEARCH_RESULTS, searchKey } from "../domain/market.ts";
import { ITEM_NOT_FOUND } from "../domain/messages.ts";
import type { AuctionDeps, Budget } from "./ports.ts";
import { fetchJson, verifyMarket } from "./provider.ts";

export interface SearchResult {
  items: PriceItem[];
  unavailable: boolean;
  needs_refresh?: boolean;
}

export async function loadItem(deps: AuctionDeps, id: number, now: Date, budget: Budget): Promise<MarketItem> {
  const old = await deps.repository.cached<MarketItem>(itemKey(id));
  if (old) return old.data;
  const data = parseItem(await fetchJson(deps, "/v1/items/" + id, budget));
  if (!data || data.id !== id) throw new AppError(404, ITEM_NOT_FOUND);
  await deps.repository.saveItems([data], now);
  return data;
}

export async function searchItems(deps: AuctionDeps, q: string, now: Date, budget: Budget): Promise<SearchResult> {
  const cacheKey = searchKey(q);
  const old = await deps.repository.cached<PriceItem[]>(cacheKey);
  if (budget.cacheOnly) {
    const known = !old && /^\d+$/.test(q) ? await deps.repository.cached<MarketItem>(itemKey(Number(q))) : null;
    return {
      items: old?.data || (known ? [known.data] : []),
      unavailable: old?.failed === 1,
      needs_refresh: known ? false : !isFresh(old, now),
    };
  }
  if (old && isFresh(old, now)) return { items: old.data, unavailable: old.failed === 1 };
  try {
    await verifyMarket(deps, now, budget);
    const data = await fetchJson(deps, "/v1/items/search?q=" + encodeURIComponent(q), budget);
    if (!Array.isArray(data)) throw new Error("search_shape");
    const items = data
      .map(parseItem)
      .filter((item): item is MarketItem => !!item)
      .filter((item) => !/^\d+$/.test(q) || item.id === Number(q))
      .slice(0, MAX_SEARCH_RESULTS);
    await deps.repository.saveItems(items, now);
    await deps.repository.putCache(cacheKey, items, now);
    return { items, unavailable: false };
  } catch {
    await deps.repository.putCache(cacheKey, old?.data || [], now, true);
    return { items: old?.data || [], unavailable: true };
  }
}
