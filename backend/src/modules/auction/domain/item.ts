import { MARKET, MAX_ITEM_ID, MAX_ITEM_NAME_LENGTH, STAMP_FUTURE_SKEW_MS } from "./market.ts";

export interface MarketItem {
  id: number;
  name: string;
  has_icon: boolean;
}

export type PriceItem = { id: number; name: string; has_icon?: boolean };

export type Loose = Record<string, unknown>;

export const isRecord = (value: unknown): value is Loose => typeof value === "object" && value !== null;

export const asRecord = (value: unknown): Loose => (isRecord(value) ? value : {});

export const validId = (id: unknown): id is number =>
  typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id <= MAX_ITEM_ID;

export const stamp = (value: unknown, nowMs: number = Date.now()): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value)) && Date.parse(value) <= nowMs + STAMP_FUTURE_SKEW_MS;

export const whole = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

export function parseItem(raw: unknown): MarketItem | null {
  if (!isRecord(raw)) return null;
  const { item_id: id, name } = raw;
  return validId(id) && typeof name === "string" && name.length > 0 && name.length <= MAX_ITEM_NAME_LENGTH
    ? { id, name, has_icon: raw.has_icon === true }
    : null;
}

export function isMarketHouse(data: unknown): boolean {
  return (
    isRecord(data) &&
    data.house_key === MARKET.house_key &&
    data.house_id === MARKET.house_id &&
    data.region === MARKET.region &&
    data.house_type === MARKET.house_type &&
    data.name === MARKET.house_name
  );
}
