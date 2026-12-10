import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { AccountsApi } from "../accounts/application/public.ts";
import type { AuctionApi } from "../auction/application/public.ts";
import type { CollectionApi } from "../collection/application/public.ts";
import type { TelegramApi } from "../telegram/application/public.ts";
import type { MaintenanceApi } from "./application/public.ts";
import { createMaintenanceBridge } from "./infrastructure/legacy-bridge.ts";

export interface MaintenanceModuleApis {
  readonly accounts: AccountsApi;
  readonly auction: AuctionApi;
  readonly collection: CollectionApi;
  readonly telegram: TelegramApi;
}

export function createMaintenanceModule(core: CoreDeps, _apis: MaintenanceModuleApis): ModuleInstance<MaintenanceApi> {
  return { api: createMaintenanceBridge(core) };
}
