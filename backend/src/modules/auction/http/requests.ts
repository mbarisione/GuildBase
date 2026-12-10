import { readLimitedText } from "../../../shared/http/body.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { isRecord, validId } from "../domain/item.ts";
import { MAX_QUOTE_IDS } from "../domain/market.ts";
import { REQUEST_INVALID } from "../../../shared/domain/messages.ts";
import { INVALID_FAVORITE, INVALID_QUOTE_IDS, SEARCH_TOO_SHORT } from "./messages.ts";

export const FAVORITES_BODY_LIMIT = 1024;

export interface FavoriteCommand {
  itemId: number;
  saved: boolean;
}

export async function readFavoriteCommand(request: Request): Promise<FavoriteCommand> {
  const invalid = new AppError(400, REQUEST_INVALID);
  let body: unknown;
  try {
    body = JSON.parse(await readLimitedText(request, FAVORITES_BODY_LIMIT, invalid));
  } catch {
    throw invalid;
  }
  const record = isRecord(body) ? body : {};
  if (!validId(record.item_id) || typeof record.saved !== "boolean") throw new AppError(400, INVALID_FAVORITE);
  return { itemId: record.item_id, saved: record.saved };
}

export function parseQuoteIds(raw: string | null): number[] {
  const ids = [...new Set((raw || "").split(",").map(Number))];
  if (!ids.length || ids.length > MAX_QUOTE_IDS || !ids.every(validId)) throw new AppError(400, INVALID_QUOTE_IDS);
  return ids;
}

export function parseSearchQuery(raw: string | null): string {
  const q = (raw || "").trim();
  if ((q.length < 2 && !/^\d+$/.test(q)) || q.length > 60) throw new AppError(400, SEARCH_TOO_SHORT);
  return q;
}
