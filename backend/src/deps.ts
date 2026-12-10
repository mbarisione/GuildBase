import type { AccountsApi } from "./modules/accounts/application/public.ts";
import type { AuctionApi } from "./modules/auction/application/public.ts";
import type { BookingApi } from "./modules/booking/application/public.ts";
import type { CollectionApi } from "./modules/collection/application/public.ts";
import type { MaintenanceApi } from "./modules/maintenance/application/public.ts";
import type { PublicationApi } from "./modules/publication/application/public.ts";
import type { TelegramApi } from "./modules/telegram/application/public.ts";
import type { CoreDeps } from "./shared/application/core-deps.ts";

export interface ModuleApis {
  readonly accounts: AccountsApi;
  readonly auction: AuctionApi;
  readonly booking: BookingApi;
  readonly collection: CollectionApi;
  readonly maintenance: MaintenanceApi;
  readonly publication: PublicationApi;
  readonly telegram: TelegramApi;
}

export interface AppDeps extends CoreDeps {
  readonly apis: ModuleApis;
}
