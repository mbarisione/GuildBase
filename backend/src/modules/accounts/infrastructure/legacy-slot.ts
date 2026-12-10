import type { AccountsSlot } from "../../../../legacy-registry.mjs";
import { coreFromLegacyEnv, type LegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { AccountsApi } from "../application/public.ts";

export function createAccountsLegacySlot(build: (core: CoreDeps) => AccountsApi): AccountsSlot {
  const api = (env: LegacyEnv) => build(coreFromLegacyEnv(env));
  return {
    route: (request, env, now = new Date()) => api(env).route(request, { now, cors: {} }),
    session: (request, env, now = new Date()) => api(env).session(request, now),
    authorize: (request, env, now = new Date(), admin = false) => api(env).authorize(request, now, admin),
    csrf: (request, actor) => api({}).csrf(request, actor),
    owned: (env, actor, now = new Date()) => api(env).owned(actor, now),
    assertOwned: (env, actor, characterId, now = new Date()) => api(env).assertOwned(actor, characterId, now),
    refreshOwnership: (env, actor, now = new Date()) => api(env).refreshOwnership(actor, now),
    cleanup: (env, now = new Date()) => api(env).cleanup(now),
    me: (env, actor, now) => api(env).me(actor, now),
  };
}

export const accountsLegacySlot: AccountsSlot | null = null;
