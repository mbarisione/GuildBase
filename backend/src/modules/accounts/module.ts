import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import { missingDatabase } from "../../shared/infrastructure/missing-database.ts";
import { createAccountsOperations } from "./application/accounts-api.ts";
import type { AccountsDeps } from "./application/ports.ts";
import type { AccountsApi } from "./application/public.ts";
import { createAccountsRouter } from "./http/router.ts";
import { createAccountsCrypto } from "./infrastructure/accounts-crypto.ts";
import { createAccountsRepository } from "./infrastructure/accounts-repository.ts";
import { createBattleNetClient } from "./infrastructure/battlenet-client.ts";
import { createAccountsLegacySlot } from "./infrastructure/legacy-slot.ts";
import { createRosterSource } from "./infrastructure/roster-source.ts";
import { createTokenSealer } from "./infrastructure/token-sealer.ts";

export function createAccountsDeps(core: CoreDeps): AccountsDeps {
  return {
    config: core.config,
    repository: createAccountsRepository(core.db ?? missingDatabase),
    battlenet: createBattleNetClient(core.http.battlenet, core.config),
    roster: createRosterSource(core.http.accountsRoster, core.config),
    sealer: createTokenSealer(core.config),
    crypto: createAccountsCrypto(),
  };
}

export function createAccountsModule(core: CoreDeps): ModuleInstance<AccountsApi> {
  const deps = createAccountsDeps(core);
  return { api: { ...createAccountsOperations(deps), route: createAccountsRouter(deps) } };
}

export const accountsLegacySlot = createAccountsLegacySlot((core) => createAccountsModule(core).api);

export { createAccountsLegacySlot };
