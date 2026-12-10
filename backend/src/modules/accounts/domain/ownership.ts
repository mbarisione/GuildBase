import { AppError } from "../../../shared/domain/app-error.ts";
import { DAY_MS } from "../../../shared/domain/constants.ts";
import {
  OWNERSHIP_REFRESH_MS,
  OWNERSHIP_RETRY_MS,
  PROFILE_NAMESPACE,
  PROFILE_ORIGIN,
  ROSTER_MAX_AGE_MS,
  VALID_OWNERSHIP_OUTCOMES,
} from "./constants.ts";
import {
  OWNERSHIP_EXPIRED,
  OWNERSHIP_NONE_VERIFIED,
  OWNERSHIP_PARTIAL,
  OWNERSHIP_VERIFIED,
  PROFILE_ACCOUNTS_UNUSABLE,
  PROFILE_CHARACTER_IDS_INVALID,
  PROFILE_NAMESPACE_MISMATCH,
  ROSTER_STALE_FOR_LINKING,
} from "./messages.ts";

export interface RosterMember {
  readonly id: unknown;
  readonly freshness?: { readonly roster?: string };
}

export interface RosterPayload {
  readonly members?: readonly RosterMember[];
  readonly last_success_at?: string;
}

export interface CurrentRoster {
  readonly members: readonly RosterMember[];
}

export function currentRoster<Roster extends RosterPayload>(
  data: Roster,
  nowMs: number,
): Roster & { readonly members: readonly RosterMember[] } {
  if (
    !Array.isArray(data.members) ||
    !data.last_success_at ||
    !Number.isFinite(Date.parse(data.last_success_at)) ||
    nowMs - Date.parse(data.last_success_at) > ROSTER_MAX_AGE_MS
  )
    throw new AppError(503, ROSTER_STALE_FOR_LINKING);
  const observed = Date.parse(data.last_success_at);
  return {
    ...data,
    members: data.members.filter(
      (member) => member.freshness?.roster && Date.parse(member.freshness.roster) === observed,
    ),
  };
}

export const rosterIds = (roster: CurrentRoster): Set<string> =>
  new Set(roster.members.map((member) => String(member.id)));

export interface ObservedOwnership {
  readonly outcome: string;
  readonly observed_at: string;
}

export function ownershipIsFresh(previous: ObservedOwnership | null, now: Date): boolean {
  if (!previous) return false;
  const observed = Date.parse(previous.observed_at);
  return (
    observed > now.getTime() - OWNERSHIP_RETRY_MS ||
    (observed > now.getTime() - OWNERSHIP_REFRESH_MS && isValidOutcome(previous.outcome))
  );
}

export const isValidOutcome = (outcome: string): boolean => VALID_OWNERSHIP_OUTCOMES.includes(outcome);

export function expireOwnership<Status extends { outcome: string; message: string; last_valid_at: string | null }>(
  ownership: Status | null,
  now: Date,
): Status | null {
  if (ownership?.last_valid_at && Date.parse(ownership.last_valid_at) <= now.getTime() - DAY_MS)
    return { ...ownership, outcome: "expired", message: OWNERSHIP_EXPIRED };
  return ownership;
}

export interface ProfileCharacter {
  readonly id: unknown;
}

interface ProfileAccount {
  readonly characters?: unknown;
}

export interface ProfilePayload {
  readonly wow_accounts?: unknown;
  readonly _links?: { readonly self?: { readonly href?: unknown } };
}

export type ProfileReading =
  | { readonly kind: "rejected"; readonly message: string }
  | { readonly kind: "usable"; readonly characters: readonly ProfileCharacter[]; readonly complete: boolean };

const rejected = (message: string): ProfileReading => ({ kind: "rejected", message });

function confirmsForeverNamespace(link: unknown): boolean {
  try {
    const url = new URL(String(link));
    return url.origin === PROFILE_ORIGIN && url.searchParams.get("namespace") === PROFILE_NAMESPACE;
  } catch {
    return false;
  }
}

export function readProfile(data: ProfilePayload): ProfileReading {
  const accounts = data.wow_accounts;
  if (!Array.isArray(accounts) || accounts.some((account) => !account || typeof account !== "object"))
    return rejected(PROFILE_ACCOUNTS_UNUSABLE);
  const self = data._links?.self?.href;
  if (self && !confirmsForeverNamespace(self)) return rejected(PROFILE_NAMESPACE_MISMATCH);
  const listed = accounts as ProfileAccount[];
  const complete = listed.every((account) => Array.isArray(account.characters));
  const characters = listed.flatMap((account) =>
    Array.isArray(account.characters) ? (account.characters as ProfileCharacter[]) : [],
  );
  if (
    characters.some(
      (character) =>
        !character || !["string", "number"].includes(typeof character.id) || !String(character.id).match(/^\d+$/),
    )
  )
    return rejected(PROFILE_CHARACTER_IDS_INVALID);
  return { kind: "usable", characters, complete };
}

export function verifiedCharacterIds(characters: readonly ProfileCharacter[], guild: ReadonlySet<string>): string[] {
  return [...new Set(characters.map((character) => String(character.id)).filter((id) => guild.has(id)))];
}

export function describeDiscovery(
  complete: boolean,
  characterCount: number,
  verifiedCount: number,
): { outcome: string; message: string } {
  if (!complete) return { outcome: "partial", message: OWNERSHIP_PARTIAL };
  return {
    outcome: characterCount ? "ok" : "empty",
    message: verifiedCount ? OWNERSHIP_VERIFIED : OWNERSHIP_NONE_VERIFIED,
  };
}
