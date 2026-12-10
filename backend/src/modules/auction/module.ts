import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import { AppError } from "../../shared/domain/app-error.ts";
import { DATABASE_NOT_CONFIGURED } from "../../shared/domain/messages.ts";
import type { AccountsApi } from "../accounts/application/public.ts";
import { cleanupAuction } from "./application/cleanup.ts";
import type { AuctionDeps } from "./application/ports.ts";
import type { AuctionApi } from "./application/public.ts";
import { createAuctionRepository } from "./infrastructure/auction-repository.ts";
import { createAuctionRouter } from "./http/router.ts";

export interface AuctionModuleApis {
  readonly accounts: AccountsApi;
}

export function createAuctionDeps(core: CoreDeps): AuctionDeps {
  if (!core.db) throw new AppError(503, DATABASE_NOT_CONFIGURED);
  return {
    repository: createAuctionRepository(core.db),
    http: core.http.auction,
    background: core.background,
    clock: () => Date.now(),
    newLease: () => crypto.randomUUID(),
  };
}

export function createAuctionModule(core: CoreDeps, apis: AuctionModuleApis): ModuleInstance<AuctionApi> {
  return {
    api: {
      route: (request, ctx) =>
        createAuctionRouter({ accounts: apis.accounts, auction: createAuctionDeps(core) })(request, ctx),
      cleanup: (now) => cleanupAuction(createAuctionDeps(core), now),
    },
  };
}
