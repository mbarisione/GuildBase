import type { BackgroundTasks } from "../../../shared/application/background.ts";
import type { HttpClient } from "../../../shared/application/http-client.ts";
import type { Checked } from "../domain/freshness.ts";
import type { HistoryPoint } from "../domain/history.ts";
import type { MarketItem } from "../domain/item.ts";
import type { Quote } from "../domain/quote.ts";

export interface CacheEntry<T> extends Checked {
  readonly data: T;
}

export interface QuoteWrite {
  readonly id: number;
  readonly value: Quote;
  readonly status: number;
}

export interface HistorySnapshot {
  readonly itemId: number;
  readonly points: readonly HistoryPoint[];
  readonly source: string;
  readonly resolution: string;
  readonly failed: boolean;
  readonly now: Date;
}

export interface AuctionRepository {
  cached<T>(key: string): Promise<CacheEntry<T> | null>;
  putCache(key: string, data: unknown, now: Date, failed?: boolean): Promise<void>;
  reserveGate(nowMs: number, binary: boolean): Promise<number | null>;
  delayGate(retryAtMs: number): Promise<void>;
  saveItems(items: readonly MarketItem[], now: Date): Promise<void>;
  quoteEntries(ids: readonly number[]): Promise<Map<number, CacheEntry<Quote>>>;
  claimQuoteRefreshes(ids: readonly number[], lease: string, now: Date): Promise<boolean[]>;
  saveQuotes(writes: readonly QuoteWrite[], now: Date): Promise<void>;
  releaseQuoteRefreshes(ids: readonly number[], lease: string): Promise<void>;
  historyPoints(itemId: number): Promise<HistoryPoint[]>;
  claimHistoryRefresh(itemId: number, now: Date): Promise<boolean>;
  saveHistory(snapshot: HistorySnapshot): Promise<void>;
  favoriteIds(accountId: string): Promise<number[]>;
  favoriteItems(ids: readonly number[]): Promise<MarketItem[]>;
  addFavorite(accountId: string, itemId: number, now: Date): Promise<void>;
  removeFavorite(accountId: string, itemId: number): Promise<void>;
  purgeHistoryPoints(cutoff: Date): Promise<void>;
  purgeCache(cutoff: Date): Promise<void>;
}

export interface AuctionDeps {
  readonly repository: AuctionRepository;
  readonly http: HttpClient;
  readonly background: BackgroundTasks | undefined;
  readonly clock: () => number;
  readonly newLease: () => string;
}

export interface Budget {
  readonly deadline?: number;
  readonly cacheOnly?: boolean;
}
