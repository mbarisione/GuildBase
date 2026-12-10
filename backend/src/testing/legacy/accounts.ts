import type { LegacyEnv } from "../../bridges/legacy-env.ts";
import { composeApp } from "../../composition.ts";
import { discover } from "../../modules/accounts/application/ownership.ts";
import type { TokenKind } from "../../modules/accounts/application/ports.ts";
import type { AccountActor } from "../../modules/accounts/application/public.ts";
import { currentRoster } from "../../modules/accounts/domain/ownership.ts";
import { createAccountsDeps } from "../../modules/accounts/module.ts";
import { createTokenSealer } from "../../modules/accounts/infrastructure/token-sealer.ts";
import { legacyCore } from "./legacy-core.ts";

const accounts = (env: LegacyEnv) => composeApp(legacyCore(env)).apis.accounts;

export default {
  cleanup: (env: LegacyEnv, now: Date = new Date()) => accounts(env).cleanup(now),
  currentRoster: (data: Parameters<typeof currentRoster>[0]) => currentRoster(data, Date.now()),
  discover: (
    env: LegacyEnv,
    account: { id: string; participant_id: string },
    access: string,
    now?: Date,
    missingScope?: boolean,
  ) => discover(createAccountsDeps(legacyCore(env)), account, access, now, missingScope),
  owned: (env: LegacyEnv, actor: AccountActor, now: Date = new Date()) => accounts(env).owned(actor, now),
  sealed: (env: LegacyEnv, accountId: string, kind: string, value: string, decrypt = false) => {
    const sealer = createTokenSealer(legacyCore(env).config);
    return decrypt
      ? sealer.open(accountId, kind as TokenKind, value)
      : sealer.seal(accountId, kind as TokenKind, value);
  },
  session: (request: Request, env: LegacyEnv, now: Date = new Date()) => accounts(env).session(request, now),
};
