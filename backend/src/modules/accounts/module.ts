import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { AccountsApi } from "./application/public.ts";
import { createAccountsBridge } from "./infrastructure/legacy-bridge.ts";

export function createAccountsModule(core: CoreDeps): ModuleInstance<AccountsApi> {
  return { api: createAccountsBridge(core) };
}

export { accountsLegacySlot, createAccountsLegacySlot } from "./infrastructure/legacy-slot.ts";
