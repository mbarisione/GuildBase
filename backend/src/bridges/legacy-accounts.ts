import { Accounts } from "../../legacy-registry.mjs";
import type { AccountsApi } from "../modules/accounts/application/public.ts";
import type { LegacyEnv } from "./legacy-env.ts";

export const registryAccounts = (env: LegacyEnv): AccountsApi => ({
  route: (request, ctx) => Accounts.route(request, env, ctx.now),
  session: (request, now) => Accounts.session(request, env, now),
  authorize: (request, now, admin) => Accounts.authorize(request, env, now, admin),
  csrf: (request, actor) => Accounts.csrf(request, actor),
  refreshOwnership: (actor, now) => Accounts.refreshOwnership(env, actor, now),
  owned: (actor, now) => Accounts.owned(env, actor, now),
  assertOwned: (actor, characterId, now) => Accounts.assertOwned(env, actor, characterId, now),
  me: (actor, now) => Accounts.me(env, actor, now),
  cleanup: (now) => Accounts.cleanup(env, now),
});
