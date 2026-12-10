import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { CollectionApi } from "./application/public.ts";
import { createCollectionBridge } from "./infrastructure/legacy-bridge.ts";

export function createCollectionModule(core: CoreDeps): ModuleInstance<CollectionApi> {
  return { api: createCollectionBridge(core) };
}
