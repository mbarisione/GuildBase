import { AppError } from "../../../shared/domain/app-error.ts";
import type { PriceItem } from "../domain/item.ts";
import { FAVORITES_LIMIT } from "../domain/messages.ts";
import type { AuctionDeps, Budget } from "./ports.ts";
import { loadItem } from "./search.ts";

export async function favoriteListing(deps: AuctionDeps, ids: readonly number[]): Promise<PriceItem[]> {
  const rows = ids.length ? await deps.repository.favoriteItems(ids) : [];
  const names = new Map(rows.map((item) => [item.id, item]));
  return ids.map((id) => names.get(id) || { id, name: "Item #" + id });
}

export async function setFavorite(
  deps: AuctionDeps,
  accountId: string,
  itemId: number,
  saved: boolean,
  now: Date,
  budget: Budget,
): Promise<number[]> {
  if (saved) {
    await loadItem(deps, itemId, now, budget);
    await deps.repository.addFavorite(accountId, itemId, now);
    if (!(await deps.repository.favoriteIds(accountId)).includes(itemId)) throw new AppError(409, FAVORITES_LIMIT);
  } else await deps.repository.removeFavorite(accountId, itemId);
  return deps.repository.favoriteIds(accountId);
}
