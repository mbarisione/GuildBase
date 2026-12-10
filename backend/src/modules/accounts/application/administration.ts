import { AppError } from "../../../shared/domain/app-error.ts";
import { DAY_MS } from "../../../shared/domain/constants.ts";
import { BOOTSTRAP_WINDOW_MS, MAX_INVITE_CHARS, PROOF_RETENTION_MS, TOKEN_RETENTION_MS } from "../domain/constants.ts";
import {
  ACCOUNT_INVALID,
  LAST_ORGANIZER,
  LEGACY_CHARACTERS_UNVERIFIED,
  LEGACY_INVITE_INVALID,
  LEGACY_LINK_CONFLICT,
  LEGACY_LINK_UNVERIFIED,
  ORGANIZER_ALREADY_CONFIGURED,
  ORGANIZER_CONFIRMATION_INVALID,
  ORGANIZER_RELOGIN_REQUIRED,
} from "../domain/messages.ts";
import { ROLE_INVALID } from "../../../shared/domain/messages.ts";
import type { AccountListing, AccountsDeps } from "./ports.ts";
import type { AccountActor } from "./public.ts";

export const listAccounts = (deps: AccountsDeps): Promise<AccountListing[]> => deps.repository.listAccounts();

export const logout = (deps: AccountsDeps, actor: AccountActor): Promise<void> =>
  deps.repository.deleteSessionByToken(actor.token_hash);

export const logoutEverywhere = (deps: AccountsDeps, actor: AccountActor): Promise<void> =>
  deps.repository.deleteSessionsOfAccount(actor.account_id);

export async function bootstrapOrganizer(
  deps: AccountsDeps,
  actor: AccountActor,
  body: Record<string, unknown>,
  now: Date,
): Promise<void> {
  const key = deps.config.ORGANIZER_KEY;
  if (!key || typeof body.key !== "string" || (await deps.crypto.sha256(body.key)) !== (await deps.crypto.sha256(key)))
    throw new AppError(403, ORGANIZER_CONFIRMATION_INVALID);
  if (Date.parse(actor.created_at) < now.getTime() - BOOTSTRAP_WINDOW_MS)
    throw new AppError(403, ORGANIZER_RELOGIN_REQUIRED);
  try {
    await deps.repository.bootstrapOrganizer({
      accountId: actor.account_id,
      participantId: actor.id,
      auditId: deps.crypto.uuid(),
      createdAt: now.toISOString(),
    });
  } catch {
    throw new AppError(409, ORGANIZER_ALREADY_CONFIGURED);
  }
}

export async function linkLegacyParticipant(
  deps: AccountsDeps,
  actor: AccountActor,
  body: Record<string, unknown>,
  now: Date,
): Promise<void> {
  if (typeof body.invite !== "string" || body.invite.length > MAX_INVITE_CHARS)
    throw new AppError(400, LEGACY_INVITE_INVALID);
  const legacy = await deps.repository.findParticipantByTokenHash(await deps.crypto.sha256(body.invite));
  if (!legacy || legacy.id === actor.id) throw new AppError(403, LEGACY_LINK_UNVERIFIED);
  const legacyCharacters = await deps.repository.participantCharacters(legacy.id);
  const proofs = await deps.repository.activeProofCharacters(actor.account_id, now.toISOString());
  if (!legacyCharacters.length || legacyCharacters.some((id) => !proofs.includes(id)))
    throw new AppError(403, LEGACY_CHARACTERS_UNVERIFIED);
  const legacyTokenHash = await deps.crypto.sha256(deps.crypto.token());
  try {
    await deps.repository.transferLegacyParticipant({
      legacyParticipantId: legacy.id,
      currentParticipantId: actor.id,
      accountId: actor.account_id,
      legacyTokenHash,
    });
  } catch {
    throw new AppError(409, LEGACY_LINK_CONFLICT);
  }
}

export async function changeRole(deps: AccountsDeps, body: Record<string, unknown>): Promise<void> {
  const accountId = body.account_id;
  if (typeof accountId !== "string" || !["organizer", "member"].includes(body.role as string))
    throw new AppError(400, ROLE_INVALID);
  if (body.role === "organizer") {
    await deps.repository.promoteOrganizer(accountId);
    return;
  }
  try {
    await deps.repository.demoteOrganizer(accountId);
  } catch {
    throw new AppError(409, LAST_ORGANIZER);
  }
}

export async function revokeSessions(deps: AccountsDeps, body: Record<string, unknown>): Promise<void> {
  if (typeof body.account_id !== "string") throw new AppError(400, ACCOUNT_INVALID);
  await deps.repository.deleteSessionsOfAccount(body.account_id);
}

export function cleanupAccounts(deps: AccountsDeps, now: Date = new Date()): Promise<void> {
  return deps.repository.cleanup({
    oauthTransactionsBefore: new Date(now.getTime() - DAY_MS).toISOString(),
    now: now.toISOString(),
    tokensStoredBefore: new Date(now.getTime() - TOKEN_RETENTION_MS).toISOString(),
    proofsVerifiedBefore: new Date(now.getTime() - PROOF_RETENTION_MS).toISOString(),
  });
}
