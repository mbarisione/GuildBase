import Auction from "../../../../auction.mjs";
import { legacyContext, toLegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { AuctionApi } from "../application/public.ts";

export function createAuctionBridge(core: CoreDeps): AuctionApi {
  const env = toLegacyEnv(core);
  return {
    route: (request, ctx) => Auction.route(request, env, ctx.now, legacyContext(core)),
    cleanup: (now) => Auction.cleanup(env, now),
  };
}
