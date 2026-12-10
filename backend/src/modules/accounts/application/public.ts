import type { ModuleRouter } from "../../../shared/application/request-context.ts";

export interface AccountActor {
  id: string;
  participant_id: string;
  account_id: string;
  session_id: string;
  token_hash: string;
  csrf_token: string;
  created_at: string;
  expires_at: string;
  subject: string;
  display_name: string;
  disabled_at: null;
  nickname: string;
  organizer: boolean;
}

export interface OwnershipStatus {
  outcome: string;
  endpoint: string;
  http_status: number | null;
  observed_at: string;
  last_valid_at: string | null;
  character_count: number | null;
  guild_count: number | null;
  message: string;
}

export interface AccountPreferences {
  ids: string[];
  mainId: string | null;
  dismissed: boolean;
  version: number;
}

export interface AccountMe {
  id: string;
  account_id: string;
  nickname: string;
  display_name: string;
  subject: string;
  organizer: boolean;
  character_ids: string[];
  csrf_token: string;
  session_expires_at: string;
  preferences: AccountPreferences;
  ownership: OwnershipStatus | null;
  association_conflicts: string[];
  bootstrap_available: boolean;
}

export interface AccountsApi {
  route: ModuleRouter;
  session(request: Request, now: Date): Promise<AccountActor | null>;
  authorize(request: Request, now: Date, admin?: boolean): Promise<AccountActor>;
  csrf(request: Request, actor: AccountActor): void;
  refreshOwnership(actor: AccountActor, now: Date): Promise<void>;
  owned(actor: AccountActor, now: Date): Promise<string[]>;
  assertOwned(actor: AccountActor, characterId: string, now: Date): Promise<void>;
  me(actor: AccountActor, now: Date): Promise<AccountMe>;
  cleanup(now: Date): Promise<void>;
}
