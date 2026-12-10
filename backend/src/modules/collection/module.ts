import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { AccountsApi } from "../accounts/application/public.ts";
import type { CollectionApi } from "./application/public.ts";
import { createCollectionBridge } from "./infrastructure/legacy-bridge.ts";

export interface CollectionModuleApis {
  readonly accounts: AccountsApi;
}

export function createCollectionModule(core: CoreDeps, _apis: CollectionModuleApis): ModuleInstance<CollectionApi> {
  return { api: createCollectionBridge(core) };
}

export { collectionLegacySlot, createCollectionLegacySlot } from "./infrastructure/legacy-slot.ts";
