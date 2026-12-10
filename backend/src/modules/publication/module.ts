import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import { sha256Hex } from "../../shared/infrastructure/web-crypto.ts";
import type { CollectionApi } from "../collection/application/public.ts";
import { createGameData } from "./application/game-data.ts";
import type { PublicationApi } from "./application/public.ts";
import { createPublicationRouter } from "./http/router.ts";

export interface PublicationModuleApis {
  readonly collection: CollectionApi;
}

export function createPublicationModule(core: CoreDeps, apis: PublicationModuleApis): ModuleInstance<PublicationApi> {
  const gameData = createGameData({
    config: core.config,
    assets: core.assets,
    game: core.http.game,
    collection: apis.collection,
  });
  const route = createPublicationRouter({ assets: core.assets, gameResponse: gameData.gameResponse, sha256Hex });
  return { api: { route, ...gameData } };
}
