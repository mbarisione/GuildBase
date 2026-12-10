import { publicationRoute } from "../../../../worker.mjs";
import { toLegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { CollectionApi } from "../../collection/application/public.ts";
import { createGameData } from "../application/game-data.ts";
import type { PublicationApi } from "../application/public.ts";

export function createPublicationBridge(core: CoreDeps, collection: CollectionApi): PublicationApi {
  const env = toLegacyEnv(core);
  const gameData = createGameData({ config: core.config, assets: core.assets, game: core.http.game, collection });
  return { route: (request) => publicationRoute(request, env), ...gameData };
}
