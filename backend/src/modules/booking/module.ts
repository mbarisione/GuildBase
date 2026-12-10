import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import { createAtomicCommand } from "../../shared/infrastructure/atomic-command.ts";
import { sha256Hex } from "../../shared/infrastructure/web-crypto.ts";
import type { AccountsApi } from "../accounts/application/public.ts";
import type { PublicationApi } from "../publication/application/public.ts";
import type { TelegramApi } from "../telegram/application/public.ts";
import type { BookingApi } from "./application/public.ts";
import { createBookingRouter } from "./http/router.ts";
import { createBookingRepository } from "./infrastructure/booking-repository.ts";
import { createBookingStatements } from "./infrastructure/booking-statements.ts";

export interface BookingModuleApis {
  readonly accounts: AccountsApi;
  readonly publication: PublicationApi;
  readonly telegram: TelegramApi;
}

export function createBookingModule(core: CoreDeps, apis: BookingModuleApis): ModuleInstance<BookingApi> {
  const { db } = core;
  if (!db)
    return {
      api: {
        route: async () => {
          throw new Error("DB binding is not configured");
        },
      },
    };
  const route = createBookingRouter({
    ...apis,
    repository: createBookingRepository(db),
    statements: createBookingStatements(),
    command: createAtomicCommand(db),
    sha256Hex,
    newId: () => crypto.randomUUID(),
  });
  return { api: { route } };
}
