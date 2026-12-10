export const MARKET = Object.freeze({
  provider: "Forever AH",
  origin: "https://forever-ah.com",
  house_key: 18,
  house_id: 110,
  region: "eu",
  house_type: "real",
  house_name: "Alliance Auction House",
  label: "Forever · Europa · PvP · Alliance",
  fresh_ms: 15 * 60 * 1000,
});

export const FAILED_RETRY_MS = 60_000;
export const STAMP_FUTURE_SKEW_MS = 300_000;
export const STALE_QUOTE_MS = 90 * 60_000;
export const ICON_TTL_MS = 7 * 86_400_000;
export const ICON_MAX_BYTES = 65_536;
export const ICON_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp"];
export const REFRESH_CLAIM_MS = 35_000;
export const GATE_INTERVAL_MS = 1_100;
export const GATE_LOOKAHEAD_MS = 2_200;
export const RETENTION_MS = 30 * 86_400_000;
export const MAX_HISTORY_POINTS = 30;
export const MAX_SOURCE_HISTORY_POINTS = 2_000;
export const MAX_SEARCH_RESULTS = 10;
export const MAX_ITEM_NAME_LENGTH = 200;
export const MAX_FAVORITES = 30;
export const MAX_QUOTE_IDS = 20;
export const MAX_CONFIRMATIONS = 3;
export const MAX_ITEM_ID = 2_147_483_647;
export const BUDGET_MS = 30_000;
export const REQUEST_TIMEOUT_MS = 20_000;

export const itemKey = (id: number): string => "item:" + id;
export const quoteKey = (id: number): string => "quote:" + MARKET.house_key + ":" + id;
export const quoteRefreshKey = (id: number): string => "refresh:quote:" + MARKET.house_key + ":" + id;
export const historyKey = (id: number): string => "history:" + MARKET.house_key + ":" + id + ":min_unit";
export const historyRefreshKey = (id: number): string => "refresh:history:" + id;
export const iconKey = (id: number): string => "icon:" + id;
export const searchKey = (query: string): string => "search:" + query.toLowerCase();
export const houseKey = (): string => "house:" + MARKET.house_key;
export const diagnosticKey = (): string => "diagnostic:" + MARKET.house_key;
