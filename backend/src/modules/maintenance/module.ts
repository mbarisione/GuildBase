import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { AccountsApi } from "../accounts/application/public.ts";
import type { AuctionApi } from "../auction/application/public.ts";
import type { CollectionApi } from "../collection/application/public.ts";
import type { TelegramApi } from "../telegram/application/public.ts";
import { cleanup } from "./application/cleanup.ts";
import type { MaintenanceApi } from "./application/public.ts";
import { createMaintenanceRepository } from "./infrastructure/maintenance-repository.ts";

export interface MaintenanceModuleApis {
  readonly accounts: AccountsApi;
  readonly auction: AuctionApi;
  readonly collection: CollectionApi;
  readonly telegram: TelegramApi;
}

export function createMaintenanceModule(core: CoreDeps, apis: MaintenanceModuleApis): ModuleInstance<MaintenanceApi> {
  const { db } = core;
  if (!db)
    return {
      api: {
        cleanup: async () => {
          throw new Error("DB binding is not configured");
        },
      },
    };
  const deps = { ...apis, repository: createMaintenanceRepository(db) };
  return { api: { cleanup: (now) => cleanup(deps, now) } };
}
