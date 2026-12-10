import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { AccountsApi } from "../accounts/application/public.ts";
import type { PublicationApi } from "../publication/application/public.ts";
import type { TelegramApi } from "../telegram/application/public.ts";
import type { BookingApi } from "./application/public.ts";
import { createBookingBridge } from "./infrastructure/legacy-bridge.ts";

export interface BookingModuleApis {
  readonly accounts: AccountsApi;
  readonly publication: PublicationApi;
  readonly telegram: TelegramApi;
}

export function createBookingModule(core: CoreDeps, _apis: BookingModuleApis): ModuleInstance<BookingApi> {
  return { api: createBookingBridge(core) };
}
