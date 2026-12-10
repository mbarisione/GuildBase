import type { Config } from "../../../shared/config.ts";
import type { RosterMember } from "../domain/ownership.ts";
import type { OwnershipStatus } from "./public.ts";

export type AccountsConfig = Pick<
  Config,
  "ORGANIZERS_ENABLED" | "ORGANIZER_KEY" | "BLIZZARD_CLIENT_ID" | "BLIZZARD_CLIENT_SECRET" | "BNET_TOKEN_KEY"
>;

export interface SessionRow {
  token_hash: string;
  id: string;
  account_id: string;
  csrf_token: string;
  created_at: string;
  expires_at: string;
  participant_id: string;
  subject: string;
  display_name: string;
  disabled_at: string | null;
  nickname: string;
  organizer: number;
}

export interface AccountRow {
  id: string;
  issuer: string;
  subject: string;
  participant_id: string;
  display_name: string;
  created_at: string;
  last_login_at: string;
  disabled_at: string | null;
}

export interface KnownAccount {
  id: string;
  participant_id: string;
  disabled_at?: string | null;
}

export interface OwnershipRecord extends OwnershipStatus {
  account_id: string;
}

export interface TokenRow {
  account_id: string;
  access_cipher: string;
  refresh_cipher: string | null;
  expires_at: string;
  stored_at: string;
}

export interface PreferencesRow {
  account_id: string;
  selected_ids: string;
  main_id: string | null;
  dismissed: number;
  version: number;
}

export interface AccountListing {
  id: string;
  subject: string;
  display_name: string;
  nickname: string;
  organizer: number;
}

export interface OwnershipStatusEntry {
  accountId: string;
  outcome: string;
  httpStatus: number | null;
  observedAt: string;
  lastValidAt: string | null;
  characterCount: number | null;
  guildCount: number | null;
  message: string;
  valid: boolean;
}

export interface TokenEntry {
  accountId: string;
  accessCipher: string;
  refreshCipher: string | null;
  expiresAt: string;
  storedAt: string;
  keepStoredAt: boolean;
}

export interface ProofChange {
  accountId: string;
  participantId: string;
  characterIds: readonly string[];
  deactivateExisting: boolean;
  verifiedAt: string;
  expiresAt: string;
}

export interface NewAccount {
  participantId: string;
  nickname: string;
  participantTokenHash: string;
  accountId: string;
  subject: string;
  displayName: string;
  createdAt: string;
}

export interface NewSession {
  previousTokenHash: string | null;
  tokenHash: string;
  sessionId: string;
  accountId: string;
  csrfToken: string;
  createdAt: string;
  expiresAt: string;
}

export interface OrganizerBootstrap {
  accountId: string;
  participantId: string;
  auditId: string;
  createdAt: string;
}

export interface LegacyTransfer {
  legacyParticipantId: string;
  currentParticipantId: string;
  accountId: string;
  legacyTokenHash: string;
}

export interface CleanupCutoffs {
  oauthTransactionsBefore: string;
  now: string;
  tokensStoredBefore: string;
  proofsVerifiedBefore: string;
}

export interface AccountsRepository {
  findSession(tokenHash: string, now: string): Promise<SessionRow | null>;
  findOwnershipRecord(accountId: string): Promise<OwnershipRecord | null>;
  findOwnershipStatus(accountId: string): Promise<OwnershipStatus | null>;
  saveOwnershipStatus(entry: OwnershipStatusEntry): Promise<void>;
  findTokens(accountId: string): Promise<TokenRow | null>;
  saveTokens(entry: TokenEntry): Promise<void>;
  ownedProofCharacters(participantId: string, accountId: string, now: string): Promise<string[]>;
  activeProofCharacters(accountId: string, now: string): Promise<string[]>;
  proofConflicts(accountId: string, participantId: string, now: string): Promise<string[]>;
  replaceProofs(change: ProofChange): Promise<void>;
  findPreferences(accountId: string): Promise<PreferencesRow | null>;
  updatePreferences(
    accountId: string,
    version: number,
    ids: readonly string[],
    mainId: string | null,
    dismissed: boolean,
  ): Promise<{ version: number } | null>;
  isOrganizerBootstrapped(): Promise<boolean>;
  countLoginAttempt(key: string, expiresAt: string): Promise<number>;
  startOAuthTransaction(stateHash: string, browserHash: string, createdAt: string, expiresAt: string): Promise<void>;
  saveOAuthDestination(stateHash: string, proposalId: string): Promise<void>;
  consumeOAuthTransaction(stateHash: string, browserHash: string, now: string): Promise<{ state_hash: string } | null>;
  findOAuthDestination(stateHash: string): Promise<string | null>;
  findAccount(issuer: string, subject: string): Promise<AccountRow | null>;
  createAccount(account: NewAccount): Promise<void>;
  recordLogin(accountId: string, at: string, displayName: string): Promise<void>;
  replaceSession(session: NewSession): Promise<void>;
  recordOAuthFailure(diagnostic: string): Promise<void>;
  deleteSessionByToken(tokenHash: string): Promise<void>;
  deleteSessionsOfAccount(accountId: string): Promise<void>;
  listAccounts(): Promise<AccountListing[]>;
  bootstrapOrganizer(entry: OrganizerBootstrap): Promise<void>;
  findParticipantByTokenHash(tokenHash: string): Promise<{ id: string } | null>;
  participantCharacters(participantId: string): Promise<string[]>;
  transferLegacyParticipant(transfer: LegacyTransfer): Promise<void>;
  promoteOrganizer(accountId: string): Promise<void>;
  demoteOrganizer(accountId: string): Promise<void>;
  cleanup(cutoffs: CleanupCutoffs): Promise<void>;
}

export interface BattleNetGateway {
  exchangeToken(params: Record<string, string>): Promise<Response>;
  fetchUserInfo(accessToken: string): Promise<Response>;
  fetchProfile(accessToken: string): Promise<Response>;
}

export interface RosterSource {
  roster(): Promise<{ readonly members: readonly RosterMember[] }>;
}

export type TokenKind = "access" | "refresh";

export interface TokenSealer {
  seal(accountId: string, kind: TokenKind, value: string): Promise<string>;
  open(accountId: string, kind: TokenKind, cipher: string): Promise<string>;
}

export interface AccountsCrypto {
  sha256(value: string): Promise<string>;
  token(): string;
  uuid(): string;
}

export interface AccountsDeps {
  readonly config: AccountsConfig;
  readonly repository: AccountsRepository;
  readonly battlenet: BattleNetGateway;
  readonly roster: RosterSource;
  readonly sealer: TokenSealer;
  readonly crypto: AccountsCrypto;
}
