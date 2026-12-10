import type { LegacyEnv } from "./src/bridges/legacy-env.ts";
import type { AccountActor, AccountMe } from "./src/modules/accounts/application/public.ts";

declare const Accounts: {
  route(request: Request, env: LegacyEnv, now?: Date): Promise<Response | null>;
  session(request: Request, env: LegacyEnv, now?: Date): Promise<AccountActor | null>;
  authorize(request: Request, env: LegacyEnv, now?: Date, admin?: boolean): Promise<AccountActor>;
  csrf(request: Request, actor: AccountActor): void;
  owned(env: LegacyEnv, actor: AccountActor, now?: Date): Promise<string[]>;
  assertOwned(env: LegacyEnv, actor: AccountActor, id: string, now?: Date): Promise<void>;
  refreshOwnership(env: LegacyEnv, actor: AccountActor, now?: Date): Promise<void>;
  cleanup(env: LegacyEnv, now?: Date): Promise<void>;
  me(env: LegacyEnv, actor: AccountActor, now: Date): Promise<AccountMe>;
  discover(
    env: LegacyEnv,
    account: { id: string; participant_id: string },
    access: string,
    now?: Date,
    missingScope?: boolean,
  ): Promise<unknown>;
  sealed(env: LegacyEnv, accountId: string, kind: string, value: string, decrypt?: boolean): Promise<string>;
  currentRoster(data: unknown): unknown;
};
export default Accounts;
