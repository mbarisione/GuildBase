import { isFresh, type Checked } from "./freshness.ts";
import { asRecord, isRecord, parseItem, stamp, whole, type PriceItem } from "./item.ts";
import { STALE_QUOTE_MS } from "./market.ts";

export type QuoteKind = "empty" | "listed" | "unknown";

export interface Quote {
  id: number;
  name: string;
  has_icon?: boolean;
  copper: number | null;
  quantity: number | null;
  observed_at: string | null;
  kind: QuoteKind;
  source_older?: boolean;
}

export interface StoredQuote extends Checked {
  readonly data: Quote;
}

export interface PricedQuote extends Omit<Quote, "has_icon"> {
  has_icon: boolean | null;
  from_cache: boolean;
  needs_refresh: boolean;
  refresh_pending: boolean;
  stale: boolean;
  lookup_failed: boolean;
  checked_at: string | null;
}

export interface QuoteDecision {
  readonly value: Quote;
  readonly failed: boolean;
}

export function parseQuote(row: unknown, nowMs: number = Date.now()): Quote | null {
  const record = asRecord(row);
  const item = parseItem(record.item);
  const current = record.current;
  if (!item || !isRecord(current) || !stamp(current.ts, nowMs)) return null;
  const quantity = whole(current.quantity) ? current.quantity : null;
  const price = whole(current.min_unit) && current.min_unit > 0 ? current.min_unit : null;
  return {
    ...item,
    copper: quantity === 0 ? null : price,
    quantity,
    observed_at: new Date(current.ts).toISOString(),
    kind: quantity === 0 ? "empty" : price !== null ? "listed" : "unknown",
  };
}

export const unknownQuote = (item: PriceItem): Quote => ({
  ...item,
  copper: null,
  quantity: null,
  observed_at: null,
  kind: "unknown",
});

export const emptyQuote = (item: PriceItem, asOf: string): Quote => ({
  ...item,
  copper: null,
  quantity: 0,
  observed_at: new Date(asOf).toISOString(),
  kind: "empty",
});

export function confirmsEmpty(data: unknown, nowMs: number = Date.now()): data is { as_of: string } {
  const record = asRecord(data);
  return (
    stamp(record.as_of, nowMs) &&
    record.total_quantity === 0 &&
    record.total_auctions === 0 &&
    Array.isArray(record.rows) &&
    record.rows.length === 0
  );
}

export function needsConfirmation(value: Quote | undefined, asOf: string): boolean {
  return !value || Date.parse(value.observed_at as string) < Date.parse(asOf);
}

export function settleQuote(
  item: PriceItem,
  received: Quote | undefined,
  previous: Quote | undefined,
  asOf: string,
): QuoteDecision {
  let value = received;
  if (!value) return { value: previous || unknownQuote(item), failed: true };
  if (value.kind === "unknown" && previous?.kind && previous.kind !== "unknown")
    return { value: previous, failed: true };
  value.source_older = Date.parse(value.observed_at as string) < Date.parse(asOf);
  if (
    previous?.observed_at &&
    previous.kind !== "unknown" &&
    Date.parse(value.observed_at as string) <= Date.parse(previous.observed_at)
  )
    value = { ...previous, source_older: !!value.source_older || !!previous.source_older };
  return { value, failed: false };
}

export const quoteStatus = (decision: QuoteDecision): number =>
  decision.failed ? 1 : decision.value.source_older ? 2 : 0;

export interface PriceFlags {
  readonly cacheOnly: boolean;
  readonly expired: boolean;
  readonly fetched: boolean;
}

export function presentQuote(
  item: PriceItem,
  entry: StoredQuote | undefined,
  flags: PriceFlags,
  now: Date,
): PricedQuote {
  const value = entry?.data || unknownQuote(item);
  const fresh = isFresh(entry, now);
  return {
    ...value,
    has_icon: value.has_icon ?? item.has_icon ?? null,
    from_cache: !flags.fetched,
    needs_refresh: !fresh,
    refresh_pending: !flags.cacheOnly && !fresh && flags.expired && !flags.fetched,
    stale:
      !!entry?.failed ||
      !!value.source_older ||
      !value.observed_at ||
      now.getTime() - Date.parse(value.observed_at) > STALE_QUOTE_MS,
    lookup_failed: entry?.failed === 1,
    checked_at: entry?.checked_at || null,
  };
}
