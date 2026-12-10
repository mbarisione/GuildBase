import Accounts from "../../../account.mjs";
import type { LegacyEnv } from "../../bridges/legacy-env.ts";
import { composeApp } from "../../composition.ts";
import type { AccountActor } from "../../modules/accounts/application/public.ts";
import { legacyCore, legacyEnv } from "./legacy-core.ts";

const accounts = (env: LegacyEnv) => composeApp(legacyCore(env)).apis.accounts;

export default {
  cleanup: (env: LegacyEnv, now: Date = new Date()) => accounts(env).cleanup(now),
  currentRoster: (data: unknown) => Accounts.currentRoster(data),
  discover: (
    env: LegacyEnv,
    account: { id: string; participant_id: string },
    access: string,
    now?: Date,
    missingScope?: boolean,
  ) => Accounts.discover(legacyEnv(env), account, access, now, missingScope),
  owned: (env: LegacyEnv, actor: AccountActor, now: Date = new Date()) => accounts(env).owned(actor, now),
  sealed: (env: LegacyEnv, accountId: string, kind: string, value: string, decrypt?: boolean) =>
    Accounts.sealed(legacyEnv(env), accountId, kind, value, decrypt),
  session: (request: Request, env: LegacyEnv, now: Date = new Date()) => accounts(env).session(request, now),
};
