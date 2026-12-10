import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { AccountsApi } from "../accounts/application/public.ts";
import type { AuctionApi } from "./application/public.ts";
import { createAuctionBridge } from "./infrastructure/legacy-bridge.ts";

export interface AuctionModuleApis {
  readonly accounts: AccountsApi;
}

export function createAuctionModule(core: CoreDeps, _apis: AuctionModuleApis): ModuleInstance<AuctionApi> {
  return { api: createAuctionBridge(core) };
}
