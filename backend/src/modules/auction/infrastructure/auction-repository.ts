import type { SqlDatabase, SqlStatement } from "../../../shared/application/sql.ts";
import type { AuctionRepository, CacheEntry, HistorySnapshot, QuoteWrite } from "../application/ports.ts";
import type { HistoryPoint } from "../domain/history.ts";
import type { MarketItem } from "../domain/item.ts";
import {
  GATE_INTERVAL_MS,
  GATE_LOOKAHEAD_MS,
  itemKey,
  MARKET,
  quoteKey,
  quoteRefreshKey,
  REFRESH_CLAIM_MS,
  historyRefreshKey,
  historyKey,
} from "../domain/market.ts";
import type { Quote } from "../domain/quote.ts";

interface CacheRow {
  key: string;
  value: string;
  checked_at: string;
  failed: number;
}

const placeholders = (count: number): string => Array.from({ length: count }, () => "?").join(",");

const parseEntry = <T>(row: CacheRow): CacheEntry<T> => ({
  checked_at: row.checked_at,
  failed: row.failed,
  data: JSON.parse(row.value) as T,
});

const QUOTE_UPSERT = `INSERT INTO auction_cache VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=CASE WHEN (COALESCE(json_extract(excluded.value,'$.observed_at'),'')>COALESCE(json_extract(auction_cache.value,'$.observed_at'),'')) OR (json_extract(auction_cache.value,'$.kind')='unknown' AND json_extract(excluded.value,'$.kind')<>'unknown' AND COALESCE(json_extract(excluded.value,'$.observed_at'),'')>=COALESCE(json_extract(auction_cache.value,'$.observed_at'),'')) THEN excluded.value ELSE auction_cache.value END,checked_at=MAX(auction_cache.checked_at,excluded.checked_at),failed=CASE WHEN excluded.checked_at>=auction_cache.checked_at THEN excluded.failed ELSE auction_cache.failed END`;

export function createAuctionRepository(db: SqlDatabase): AuctionRepository {
  const quoteRows = async (ids: readonly number[]): Promise<CacheRow[]> =>
    (
      await db
        .prepare("SELECT * FROM auction_cache WHERE key IN (" + placeholders(ids.length) + ")")
        .bind(...ids.map((id) => quoteKey(id)))
        .all<CacheRow>()
    ).results;

  return {
    async cached<T>(key: string): Promise<CacheEntry<T> | null> {
      const row = await db.prepare("SELECT * FROM auction_cache WHERE key=?").bind(key).first<CacheRow>();
      return row ? parseEntry<T>(row) : null;
    },

    async putCache(key: string, data: unknown, now: Date, failed = false): Promise<void> {
      await db
        .prepare(
          "INSERT INTO auction_cache VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,checked_at=excluded.checked_at,failed=excluded.failed",
        )
        .bind(key, JSON.stringify(data), now.toISOString(), failed ? 1 : 0)
        .run();
    },

    async reserveGate(nowMs: number, binary: boolean): Promise<number | null> {
      const gate = await db
        .prepare(
          "INSERT INTO auction_gate VALUES (1,?) ON CONFLICT(id) DO UPDATE SET next_at=MAX(auction_gate.next_at,?)+1100 WHERE auction_gate.next_at<=? RETURNING next_at",
        )
        .bind(nowMs + GATE_INTERVAL_MS, nowMs, nowMs + (binary ? 0 : GATE_LOOKAHEAD_MS))
        .first<{ next_at: number }>();
      return gate ? gate.next_at : null;
    },

    async delayGate(retryAtMs: number): Promise<void> {
      await db.prepare("UPDATE auction_gate SET next_at=MAX(next_at,?) WHERE id=1").bind(retryAtMs).run();
    },

    async saveItems(items: readonly MarketItem[], now: Date): Promise<void> {
      if (items.length)
        await db.batch(
          items.map((m) =>
            db
              .prepare(
                "INSERT INTO auction_cache VALUES (?,?,?,0) ON CONFLICT(key) DO UPDATE SET value=excluded.value,checked_at=excluded.checked_at,failed=0",
              )
              .bind(itemKey(m.id), JSON.stringify(m), now.toISOString()),
          ),
        );
    },

    async quoteEntries(ids: readonly number[]): Promise<Map<number, CacheEntry<Quote>>> {
      const rows = await quoteRows(ids);
      return new Map(rows.map((row) => [Number(row.key.split(":").at(-1)), parseEntry<Quote>(row)]));
    },

    async claimQuoteRefreshes(ids: readonly number[], lease: string, now: Date): Promise<boolean[]> {
      const results = await db.batch(
        ids.map((id) =>
          db
            .prepare(
              "INSERT INTO auction_cache SELECT ?,?,?,0 WHERE NOT EXISTS (SELECT 1 FROM auction_cache WHERE key=? AND checked_at>CASE WHEN failed=1 THEN ? ELSE ? END) ON CONFLICT(key) DO UPDATE SET value=excluded.value,checked_at=excluded.checked_at WHERE auction_cache.checked_at<=? RETURNING key",
            )
            .bind(
              quoteRefreshKey(id),
              JSON.stringify({ lease }),
              now.toISOString(),
              quoteKey(id),
              new Date(now.getTime() - 60000).toISOString(),
              new Date(now.getTime() - MARKET.fresh_ms).toISOString(),
              new Date(now.getTime() - REFRESH_CLAIM_MS).toISOString(),
            ),
        ),
      );
      return results.map((result) => (result.meta?.changes ?? 0) > 0);
    },

    async saveQuotes(writes: readonly QuoteWrite[], now: Date): Promise<void> {
      await db.batch(
        writes.map(({ id, value, status }) =>
          db.prepare(QUOTE_UPSERT).bind(quoteKey(id), JSON.stringify(value), now.toISOString(), status),
        ),
      );
    },

    async releaseQuoteRefreshes(ids: readonly number[], lease: string): Promise<void> {
      await db.batch(
        ids.map((id) =>
          db
            .prepare("DELETE FROM auction_cache WHERE key=? AND json_extract(value,'$.lease')=?")
            .bind(quoteRefreshKey(id), lease),
        ),
      );
    },

    async historyPoints(itemId: number): Promise<HistoryPoint[]> {
      return (
        await db
          .prepare(
            "SELECT observed_at,copper,quantity FROM auction_history_points WHERE item_id=? ORDER BY observed_at",
          )
          .bind(itemId)
          .all<HistoryPoint>()
      ).results;
    },

    async claimHistoryRefresh(itemId: number, now: Date): Promise<boolean> {
      const claim = await db
        .prepare(
          "INSERT INTO auction_cache VALUES (?,?,?,0) ON CONFLICT(key) DO UPDATE SET checked_at=excluded.checked_at WHERE auction_cache.checked_at<=? RETURNING key",
        )
        .bind(
          historyRefreshKey(itemId),
          "{}",
          now.toISOString(),
          new Date(now.getTime() - REFRESH_CLAIM_MS).toISOString(),
        )
        .first();
      return !!claim;
    },

    async saveHistory({ itemId, points, source, resolution, failed, now }: HistorySnapshot): Promise<void> {
      const writes: SqlStatement[] = points.map((p) =>
        db
          .prepare("INSERT INTO auction_history_points VALUES (?,?,?,?) ON CONFLICT(item_id,observed_at) DO NOTHING")
          .bind(itemId, p.observed_at, p.copper, p.quantity),
      );
      writes.push(
        db
          .prepare(
            "DELETE FROM auction_history_points WHERE item_id=? AND observed_at NOT IN (SELECT observed_at FROM auction_history_points WHERE item_id=? ORDER BY observed_at DESC LIMIT 30)",
          )
          .bind(itemId, itemId),
      );
      writes.push(
        db
          .prepare(
            "INSERT INTO auction_cache VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=CASE WHEN excluded.checked_at>=auction_cache.checked_at THEN excluded.value ELSE auction_cache.value END,checked_at=MAX(auction_cache.checked_at,excluded.checked_at),failed=CASE WHEN excluded.checked_at>=auction_cache.checked_at THEN excluded.failed ELSE auction_cache.failed END",
          )
          .bind(historyKey(itemId), JSON.stringify({ source, resolution }), now.toISOString(), failed ? 1 : 0),
      );
      await db.batch(writes);
    },

    async favoriteIds(accountId: string): Promise<number[]> {
      return (
        await db
          .prepare("SELECT item_id FROM auction_favorites WHERE account_id=? ORDER BY created_at,item_id")
          .bind(accountId)
          .all<{ item_id: number }>()
      ).results.map((row) => row.item_id);
    },

    async favoriteItems(ids: readonly number[]): Promise<MarketItem[]> {
      const rows = (
        await db
          .prepare("SELECT value FROM auction_cache WHERE key IN (" + placeholders(ids.length) + ")")
          .bind(...ids.map((id) => itemKey(id)))
          .all<{ value: string }>()
      ).results;
      return rows.map((row) => JSON.parse(row.value) as MarketItem);
    },

    async addFavorite(accountId: string, itemId: number, now: Date): Promise<void> {
      await db
        .prepare(
          "INSERT INTO auction_favorites SELECT ?,?,? WHERE (SELECT COUNT(*) FROM auction_favorites WHERE account_id=?)<30 ON CONFLICT(account_id,item_id) DO NOTHING",
        )
        .bind(accountId, itemId, now.toISOString(), accountId)
        .run();
    },

    async removeFavorite(accountId: string, itemId: number): Promise<void> {
      await db.prepare("DELETE FROM auction_favorites WHERE account_id=? AND item_id=?").bind(accountId, itemId).run();
    },

    async purgeHistoryPoints(cutoff: Date): Promise<void> {
      await db
        .prepare(
          "DELETE FROM auction_history_points WHERE NOT EXISTS(SELECT 1 FROM auction_cache c WHERE c.key='history:18:'||auction_history_points.item_id||':min_unit' AND c.checked_at>=?)",
        )
        .bind(cutoff.toISOString())
        .run();
    },

    async purgeCache(cutoff: Date): Promise<void> {
      await db
        .prepare(
          "DELETE FROM auction_cache WHERE checked_at<? AND key NOT IN (SELECT 'item:'||item_id FROM auction_favorites)",
        )
        .bind(cutoff.toISOString())
        .run();
    },
  };
}
