import { AppError } from "../../../shared/domain/app-error.ts";
import { OWNERSHIP_PROOF_MS, TOKEN_CAP_SECONDS } from "../domain/constants.ts";
import {
  CHARACTER_NOT_VERIFIED,
  OWNERSHIP_RELINK,
  PROFILE_NOT_JSON,
  PROFILE_REQUEST_FAILED,
  PROFILE_ROSTER_UNAVAILABLE,
  PROFILE_SCOPE_MISSING,
  profileHttpFailure,
} from "../domain/messages.ts";
import type { TokenGrant } from "../domain/oauth.ts";
import {
  describeDiscovery,
  isValidOutcome,
  ownershipIsFresh,
  readProfile,
  rosterIds,
  verifiedCharacterIds,
  type CurrentRoster,
  type ProfilePayload,
} from "../domain/ownership.ts";
import { exchangeToken } from "./token-exchange.ts";
import type { AccountsDeps, KnownAccount } from "./ports.ts";
import type { AccountActor } from "./public.ts";

interface Counts {
  readonly total?: number;
  readonly guild?: number;
}

export async function recordOwnershipStatus(
  deps: AccountsDeps,
  accountId: string,
  outcome: string,
  httpStatus: number | null,
  now: Date,
  message: string,
  counts: Counts = {},
): Promise<void> {
  const valid = isValidOutcome(outcome);
  await deps.repository.saveOwnershipStatus({
    accountId,
    outcome,
    httpStatus,
    observedAt: now.toISOString(),
    lastValidAt: valid ? now.toISOString() : null,
    characterCount: counts.total ?? null,
    guildCount: counts.guild ?? null,
    message,
    valid,
  });
}

export async function discover(
  deps: AccountsDeps,
  account: KnownAccount,
  access: string,
  now: Date = new Date(),
  missingScope = false,
): Promise<void> {
  if (missingScope) {
    await recordOwnershipStatus(deps, account.id, "unavailable", null, now, PROFILE_SCOPE_MISSING);
    return;
  }
  let response: Response;
  try {
    response = await deps.battlenet.fetchProfile(access);
  } catch {
    await recordOwnershipStatus(deps, account.id, "failed", null, now, PROFILE_REQUEST_FAILED);
    return;
  }
  if (!response.ok) {
    await recordOwnershipStatus(deps, account.id, "failed", response.status, now, profileHttpFailure(response.status));
    return;
  }
  let data: ProfilePayload;
  try {
    data = (await response.json()) as ProfilePayload;
  } catch {
    await recordOwnershipStatus(deps, account.id, "unavailable", response.status, now, PROFILE_NOT_JSON);
    return;
  }
  const reading = readProfile(data);
  if (reading.kind === "rejected") {
    await recordOwnershipStatus(deps, account.id, "unavailable", response.status, now, reading.message);
    return;
  }
  const { characters, complete } = reading;
  let roster: CurrentRoster;
  try {
    roster = await deps.roster.roster();
  } catch {
    await recordOwnershipStatus(deps, account.id, "failed", response.status, now, PROFILE_ROSTER_UNAVAILABLE);
    return;
  }
  const ids = verifiedCharacterIds(characters, rosterIds(roster));
  await deps.repository.replaceProofs({
    accountId: account.id,
    participantId: account.participant_id,
    characterIds: ids,
    deactivateExisting: complete,
    verifiedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + OWNERSHIP_PROOF_MS).toISOString(),
  });
  const { outcome, message } = describeDiscovery(complete, characters.length, ids.length);
  await recordOwnershipStatus(deps, account.id, outcome, response.status, now, message, {
    total: characters.length,
    guild: ids.length,
  });
}

export async function rememberTokens(
  deps: AccountsDeps,
  account: { id: string },
  data: TokenGrant,
  now: Date,
  keepStored = false,
): Promise<void> {
  const accessCipher = await deps.sealer.seal(account.id, "access", data.access_token);
  const refreshCipher = data.refresh_token ? await deps.sealer.seal(account.id, "refresh", data.refresh_token) : null;
  await deps.repository.saveTokens({
    accountId: account.id,
    accessCipher,
    refreshCipher,
    expiresAt: new Date(now.getTime() + Math.min(data.expires_in, TOKEN_CAP_SECONDS) * 1000).toISOString(),
    storedAt: now.toISOString(),
    keepStoredAt: keepStored,
  });
}

export async function refreshOwnership(deps: AccountsDeps, actor: AccountActor, now: Date = new Date()): Promise<void> {
  const previous = await deps.repository.findOwnershipRecord(actor.account_id);
  if (ownershipIsFresh(previous, now)) return;
  const stored = await deps.repository.findTokens(actor.account_id);
  if (!stored) return;
  try {
    let access: string;
    if (stored.expires_at > now.toISOString())
      access = await deps.sealer.open(actor.account_id, "access", stored.access_cipher);
    else if (stored.refresh_cipher) {
      const refresh = await deps.sealer.open(actor.account_id, "refresh", stored.refresh_cipher);
      const data = await exchangeToken(deps, { grant_type: "refresh_token", refresh_token: refresh });
      const grant = data.refresh_token ? data : { ...data, refresh_token: refresh };
      await rememberTokens(deps, { id: actor.account_id }, grant, now, true);
      access = grant.access_token;
    } else return;
    await discover(deps, { id: actor.account_id, participant_id: actor.id }, access, now);
  } catch {
    await recordOwnershipStatus(deps, actor.account_id, "failed", null, now, OWNERSHIP_RELINK);
  }
}

export async function owned(deps: AccountsDeps, actor: AccountActor, now: Date = new Date()): Promise<string[]> {
  const proven = await deps.repository.ownedProofCharacters(actor.id, actor.account_id, now.toISOString());
  const ids = rosterIds(await deps.roster.roster());
  return proven.filter((id) => ids.has(id));
}

export async function assertOwned(
  deps: AccountsDeps,
  actor: AccountActor,
  characterId: string,
  now: Date = new Date(),
): Promise<void> {
  await refreshOwnership(deps, actor, now);
  if (!(await owned(deps, actor, now)).includes(characterId)) throw new AppError(403, CHARACTER_NOT_VERIFIED);
}
