import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { CollectionApi } from "../collection/application/public.ts";
import { createPublicationBridge } from "./infrastructure/legacy-bridge.ts";
import type { PublicationApi } from "./application/public.ts";

export interface PublicationModuleApis {
  readonly collection: CollectionApi;
}

export function createPublicationModule(core: CoreDeps, apis: PublicationModuleApis): ModuleInstance<PublicationApi> {
  return { api: createPublicationBridge(core, apis.collection) };
}
