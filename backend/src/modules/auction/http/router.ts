import type { ModuleRouter } from "../../../shared/application/request-context.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { json } from "../../../shared/http/json.ts";
import { createRouteTable, route, type Route } from "../../../shared/http/routes.ts";
import type { AccountActor, AccountsApi } from "../../accounts/application/public.ts";
import { favoriteListing, setFavorite } from "../application/favorites.ts";
import { loadHistory, readStoredHistory } from "../application/history.ts";
import { loadIcon } from "../application/icon.ts";
import type { AuctionDeps, Budget } from "../application/ports.ts";
import { loadPrices } from "../application/prices.ts";
import { searchItems } from "../application/search.ts";
import { validId, type PriceItem } from "../domain/item.ts";
import { BUDGET_MS, MARKET } from "../domain/market.ts";
import { METHOD_NOT_SUPPORTED } from "../../../shared/domain/messages.ts";
import {
  INVALID_ITEM_ID,
  MEMBER_REQUIRED,
  AUCTION_OPERATION_NOT_FOUND,
  AUCTION_ORIGIN_MISMATCH,
  WATCHES_RETIRED,
} from "./messages.ts";
import { parseQuoteIds, parseSearchQuery, readFavoriteCommand } from "./requests.ts";
import { iconResponse } from "./responses.ts";

export interface AuctionRouterDeps {
  readonly accounts: Pick<AccountsApi, "authorize" | "refreshOwnership" | "owned">;
  readonly auction: AuctionDeps;
}

interface Session {
  readonly url: URL;
  readonly now: Date;
  readonly actor: AccountActor;
  readonly budget: Budget;
}

const HISTORY_PATH = /^\/auction\/history\/(\d+)$/;
const ICON_PATH = /^\/auction\/icon\/(\d+)$/;
const ANY_PATH = /^/;

function itemId(match: RegExpExecArray | null): number {
  const id = Number(match?.[1]);
  if (!validId(id)) throw new AppError(400, INVALID_ITEM_ID);
  return id;
}

async function listing(deps: AuctionDeps, request: Request, session: Session): Promise<Response> {
  const { url, now, actor, budget } = session;
  if (request.method !== "GET") throw new AppError(405, METHOD_NOT_SUPPORTED);
  const ids = await deps.repository.favoriteIds(actor.account_id);
  let items: PriceItem[] = [];
  let unavailable = false;
  let searchNeedsRefresh = false;
  if (url.pathname === "/auction/search") {
    const found = await searchItems(deps, parseSearchQuery(url.searchParams.get("q")), now, budget);
    items = found.items;
    unavailable = found.unavailable;
    searchNeedsRefresh = !!found.needs_refresh;
  } else if (url.pathname === "/auction/favorites") items = await favoriteListing(deps, ids);
  else throw new AppError(404, AUCTION_OPERATION_NOT_FOUND);
  const quotes = await loadPrices(deps, items, now, budget);
  return json({
    refresh_needed: searchNeedsRefresh || quotes.some((i) => i.needs_refresh),
    market: { provider: MARKET.provider, label: MARKET.label, house_id: MARKET.house_id, house_key: MARKET.house_key },
    favorite_ids: ids,
    items: quotes,
    search_unavailable: unavailable,
  });
}

function routes(deps: AuctionDeps, session: Session): Route[] {
  const { url, now, actor, budget } = session;
  return [
    route("GET", HISTORY_PATH, async (_request, _ctx, match) => {
      const id = itemId(match);
      const stored = await readStoredHistory(deps, id, now, url.searchParams.get("refresh") === "1");
      return json(stored ?? (await loadHistory(deps, id, now, budget)));
    }),
    route("GET", "/auction/quotes", async () => {
      const ids = parseQuoteIds(url.searchParams.get("ids"));
      const items = await loadPrices(
        deps,
        ids.map((id) => ({ id, name: "Item #" + id })),
        now,
        budget,
      );
      return json({ items, refresh_needed: items.some((i) => i.needs_refresh) });
    }),
    route("GET", ICON_PATH, async (_request, _ctx, match) =>
      iconResponse(await loadIcon(deps, itemId(match), now, budget)),
    ),
    route("*", "/auction/watches", () => {
      throw new AppError(410, WATCHES_RETIRED);
    }),
    route("POST", "/auction/favorites", async (request) => {
      const command = await readFavoriteCommand(request);
      return json({
        favorite_ids: await setFavorite(deps, actor.account_id, command.itemId, command.saved, now, budget),
      });
    }),
    route("*", ANY_PATH, (request) => listing(deps, request, session)),
  ];
}

export function createAuctionRouter({ accounts, auction }: AuctionRouterDeps): ModuleRouter {
  return async (request, ctx) => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/auction/")) return null;
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) throw new AppError(403, AUCTION_ORIGIN_MISMATCH);
    const actor = await accounts.authorize(request, ctx.now);
    await accounts.refreshOwnership(actor, ctx.now);
    if (!(await accounts.owned(actor, ctx.now)).length) throw new AppError(403, MEMBER_REQUIRED);
    const budget: Budget = { deadline: auction.clock() + BUDGET_MS, cacheOnly: url.searchParams.get("cached") === "1" };
    return createRouteTable(routes(auction, { url, now: ctx.now, actor, budget }))(request, ctx);
  };
}
