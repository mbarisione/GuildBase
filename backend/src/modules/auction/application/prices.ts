import { isFresh } from "../domain/freshness.ts";
import { asRecord, isMarketHouse, stamp, type PriceItem } from "../domain/item.ts";
import { MARKET, MAX_CONFIRMATIONS } from "../domain/market.ts";
import {
  confirmsEmpty,
  emptyQuote,
  needsConfirmation,
  parseQuote,
  presentQuote,
  quoteStatus,
  settleQuote,
  unknownQuote,
  type PricedQuote,
  type Quote,
} from "../domain/quote.ts";
import type { AuctionDeps, Budget, CacheEntry, QuoteWrite } from "./ports.ts";
import { fetchJson, verifyMarket } from "./provider.ts";

type Entries = Map<number, CacheEntry<Quote>>;

async function confirmEmpty(deps: AuctionDeps, item: PriceItem, budget: Budget): Promise<Quote | null> {
  try {
    const empty = await fetchJson(deps, `/v1/houses/${MARKET.house_key}/items/${item.id}/auctions`, budget);
    return confirmsEmpty(empty, deps.clock()) ? emptyQuote(item, empty.as_of) : null;
  } catch {
    return null;
  }
}

async function refreshQuotes(
  deps: AuctionDeps,
  needed: readonly PriceItem[],
  old: Entries,
  now: Date,
  budget: Budget,
  writes: QuoteWrite[],
): Promise<void> {
  const save = (id: number, value: Quote, status: number) => {
    old.set(id, { data: value, checked_at: now.toISOString(), failed: status });
    writes.push({ id, value, status });
  };
  try {
    await verifyMarket(deps, now, budget);
    const data = asRecord(
      await fetchJson(deps, `/v1/houses/${MARKET.house_key}/market?ids=` + needed.map((m) => m.id).join(","), budget),
    );
    const { house, as_of: asOf, rows } = data;
    if (!isMarketHouse(house) || !stamp(asOf, deps.clock()) || !Array.isArray(rows)) throw new Error("market_mismatch");
    const received = new Map<number, Quote>();
    for (const row of rows as unknown[]) {
      const quote = parseQuote(row, deps.clock());
      if (quote) received.set(quote.id, quote);
    }
    let confirmations = 0;
    for (const item of needed) {
      let value = received.get(item.id);
      if (needsConfirmation(value, asOf) && confirmations++ < MAX_CONFIRMATIONS)
        value = (await confirmEmpty(deps, item, budget)) ?? value;
      const decision = settleQuote(item, value, old.get(item.id)?.data, asOf);
      save(item.id, decision.value, quoteStatus(decision));
    }
  } catch {
    for (const item of needed) save(item.id, old.get(item.id)?.data || unknownQuote(item), 1);
  }
}

export async function loadPrices(
  deps: AuctionDeps,
  items: readonly PriceItem[],
  now: Date,
  budget: Budget,
): Promise<PricedQuote[]> {
  const { repository } = deps;
  const ids = items.map((m) => m.id);
  const old: Entries = items.length ? await repository.quoteEntries(ids) : new Map();
  const writes: QuoteWrite[] = [];
  const expired = items.filter((m) => !isFresh(old.get(m.id), now));
  const needed: PriceItem[] = [];
  const claimable = !budget.cacheOnly && expired.length > 0;
  const lease = claimable ? deps.newLease() : "";
  if (claimable) {
    const claimed = await repository.claimQuoteRefreshes(
      expired.map((m) => m.id),
      lease,
      now,
    );
    claimed.forEach((won, index) => {
      const item = expired[index];
      if (won && item) needed.push(item);
    });
  }
  if (needed.length) await refreshQuotes(deps, needed, old, now, budget, writes);
  if (writes.length) await repository.saveQuotes(writes, now);
  if (expired.length && !budget.cacheOnly)
    for (const [id, entry] of await repository.quoteEntries(ids)) old.set(id, entry);
  if (needed.length)
    await repository.releaseQuoteRefreshes(
      needed.map((m) => m.id),
      lease,
    );
  const fetched = new Set(needed.map((m) => m.id));
  const stale = new Set(expired.map((m) => m.id));
  return items.map((item) =>
    presentQuote(
      item,
      old.get(item.id),
      { cacheOnly: !!budget.cacheOnly, expired: stale.has(item.id), fetched: fetched.has(item.id) },
      now,
    ),
  );
}
