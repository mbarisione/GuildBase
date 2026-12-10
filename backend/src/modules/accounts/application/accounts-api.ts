import { cleanupAccounts } from "./administration.ts";
import { assertOwned, owned, refreshOwnership } from "./ownership.ts";
import type { AccountsDeps } from "./ports.ts";
import { me } from "./profile.ts";
import type { AccountsApi } from "./public.ts";
import { authorize, csrf, session } from "./session.ts";

export type AccountsOperations = Omit<AccountsApi, "route">;

export function createAccountsOperations(deps: AccountsDeps): AccountsOperations {
  return {
    session: (request, now) => session(deps, request, now),
    authorize: (request, now, admin = false) => authorize(deps, request, now, admin),
    csrf,
    refreshOwnership: (actor, now) => refreshOwnership(deps, actor, now),
    owned: (actor, now) => owned(deps, actor, now),
    assertOwned: (actor, characterId, now) => assertOwned(deps, actor, characterId, now),
    me: (actor, now) => me(deps, actor, now),
    cleanup: (now) => cleanupAccounts(deps, now),
  };
}
