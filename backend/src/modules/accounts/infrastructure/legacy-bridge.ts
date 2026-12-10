import Accounts from "../../../../account.mjs";
import { toLegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { AccountsApi } from "../application/public.ts";

export function createAccountsBridge(core: CoreDeps): AccountsApi {
  const env = toLegacyEnv(core);
  return {
    route: (request, ctx) => Accounts.route(request, env, ctx.now),
    session: (request, now) => Accounts.session(request, env, now),
    authorize: (request, now, admin = false) => Accounts.authorize(request, env, now, admin),
    csrf: (request, actor) => Accounts.csrf(request, actor),
    refreshOwnership: (actor, now) => Accounts.refreshOwnership(env, actor, now),
    owned: (actor, now) => Accounts.owned(env, actor, now),
    assertOwned: (actor, characterId, now) => Accounts.assertOwned(env, actor, characterId, now),
    me: (actor, now) => Accounts.me(env, actor, now),
    cleanup: (now) => Accounts.cleanup(env, now),
  };
}
