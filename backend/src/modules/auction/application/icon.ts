import { AppError } from "../../../shared/domain/app-error.ts";
import { isIconExpired } from "../domain/freshness.ts";
import { decodeIcon, encodeIcon, isUnavailableIcon, type IconData } from "../domain/icon.ts";
import { ICON_MAX_BYTES, ICON_TYPES, iconKey } from "../domain/market.ts";
import { ICON_UNAVAILABLE } from "../domain/messages.ts";
import type { AuctionDeps, Budget } from "./ports.ts";
import { fetchBinary } from "./provider.ts";

export type IconResult = { kind: "image"; type: string; bytes: Uint8Array } | { kind: "unavailable" };

async function fetchIcon(deps: AuctionDeps, id: number, now: Date, budget: Budget): Promise<IconResult> {
  const cacheKey = iconKey(id);
  let row = await deps.repository.cached<IconData>(cacheKey);
  if (!row || isIconExpired(row, now)) {
    const response = await fetchBinary(deps, "/v1/items/" + id + "/icon", budget);
    const type = (response.headers.get("Content-Type") || "").split(";")[0] as string;
    if (!ICON_TYPES.includes(type)) throw new AppError(502, ICON_UNAVAILABLE);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > ICON_MAX_BYTES) throw new AppError(502, ICON_UNAVAILABLE);
    const data = { type, body: encodeIcon(bytes) };
    await deps.repository.putCache(cacheKey, data, now);
    row = { data, checked_at: now.toISOString(), failed: 0 };
  }
  if (isUnavailableIcon(row.data)) return { kind: "unavailable" };
  return { kind: "image", type: row.data.type, bytes: decodeIcon(row.data.body) };
}

export async function loadIcon(deps: AuctionDeps, id: number, now: Date, budget: Budget): Promise<IconResult> {
  try {
    return await fetchIcon(deps, id, now, budget);
  } catch {
    await deps.repository.putCache(iconKey(id), { unavailable: true }, now, true);
    return { kind: "unavailable" };
  }
}
