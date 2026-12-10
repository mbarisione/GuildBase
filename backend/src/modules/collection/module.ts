import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { AccountsApi } from "../accounts/application/public.ts";
import type { CollectionApi } from "./application/public.ts";
import { cleanup, publishedVersion, snapshotResponse } from "./application/snapshots.ts";
import { createCollectionRouter } from "./http/router.ts";
import { createCollectionDeps } from "./infrastructure/collection-deps.ts";
import { createCollectionLegacySlot } from "./infrastructure/legacy-slot.ts";

export interface CollectionModuleApis {
  readonly accounts: AccountsApi;
}

export function createCollectionModule(core: CoreDeps, apis: CollectionModuleApis): ModuleInstance<CollectionApi> {
  const deps = createCollectionDeps(core);
  return {
    api: {
      route: createCollectionRouter(deps, apis.accounts),
      snapshotResponse: (name, headers) => snapshotResponse(deps, name, headers),
      publishedVersion: () => publishedVersion(deps),
      cleanup: (now) => cleanup(deps, now),
    },
  };
}

export { createCollectionLegacySlot };

export const collectionLegacySlot = createCollectionLegacySlot(
  (core, accounts) => createCollectionModule(core, { accounts }).api,
);
