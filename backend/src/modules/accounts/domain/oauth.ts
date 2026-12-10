import { BattleNetError, type TokenShape } from "./battlenet-error.ts";
import { DEFAULT_TOKEN_LIFETIME_SECONDS, ISSUER } from "./constants.ts";
import { TOKEN_INVALID } from "./messages.ts";

export interface BattleNetCredentials {
  readonly BLIZZARD_CLIENT_ID?: string | undefined;
  readonly BLIZZARD_CLIENT_SECRET?: string | undefined;
  readonly BNET_TOKEN_KEY?: string | undefined;
}

export function isBattleNetConfigured(config: BattleNetCredentials): boolean {
  return !!(
    config.BLIZZARD_CLIENT_ID &&
    config.BLIZZARD_CLIENT_SECRET &&
    /^[a-f0-9]{64}$/.test(config.BNET_TOKEN_KEY || "")
  );
}

export function proposalDestination(url: string): string | null {
  const value = new URL(url).searchParams.get("proposal");
  return /^[a-f0-9-]{32,36}$/.test(value || "") ? (value as string) : null;
}

export function authorizeUrl(clientId: string | undefined, redirectUri: string, state: string): string {
  const url = new URL(ISSUER + "/authorize");
  for (const [key, value] of Object.entries({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid wow.profile",
    state,
  }))
    url.searchParams.set(key, value as string);
  return url.href;
}

export function callbackRoute(outcome: string, destination: string | null): string {
  return destination && outcome === "ok"
    ? "calendar?proposal=" + destination
    : "account?login=" + outcome + (destination ? "&proposal=" + destination : "");
}

export const entryRoute = (destination: string | null): string =>
  destination ? "calendar?proposal=" + destination : "home";

export function displayName(battletag: unknown): string {
  return typeof battletag === "string" ? (battletag.split("#")[0] as string).slice(0, 30) : "Giocatore";
}

export interface TokenPayload {
  access_token?: unknown;
  refresh_token?: string;
  expires_in?: unknown;
  scope?: unknown;
  error?: unknown;
  [field: string]: unknown;
}

export interface TokenGrant {
  readonly access_token: string;
  readonly refresh_token?: string;
  readonly expires_in: number;
  readonly ownership_scope_missing?: true;
}

export function normalizeTokenResponse(data: TokenPayload, upstreamStatus: number): TokenGrant {
  if (typeof data.access_token !== "string" || !data.access_token || data.error) {
    const tokenShape: TokenShape = {
      access_type: typeof data.access_token,
      expires_type: typeof data.expires_in,
      error_present: !!data.error,
    };
    throw new BattleNetError(502, TOKEN_INVALID, { upstreamStatus, reason: "token_shape", tokenShape });
  }
  const lifetime = Number(data.expires_in);
  const grant = {
    ...data,
    access_token: data.access_token,
    expires_in: Number.isFinite(lifetime) && lifetime > 0 ? lifetime : DEFAULT_TOKEN_LIFETIME_SECONDS,
  } as TokenGrant & { ownership_scope_missing?: boolean };
  if (typeof data.scope === "string" && !data.scope.split(/\s+/).includes("wow.profile"))
    grant.ownership_scope_missing = true;
  return grant as TokenGrant;
}

export interface IdentityShape {
  readonly sub_type: string;
  readonly id_type: string;
}

export interface FailureDiagnostic {
  readonly stage: string;
  readonly http_status: number | null;
  readonly reason: string;
  readonly exception_type: string | null;
  readonly token_shape: TokenShape | null;
  readonly identity_shape: IdentityShape | null;
  readonly observed_at: string;
}

export function describeFailure(
  cause: unknown,
  stage: string,
  identityShape: IdentityShape | null,
  observedAt: string,
): FailureDiagnostic {
  const failure = cause instanceof BattleNetError ? cause : undefined;
  return {
    stage,
    http_status: Number.isInteger(failure?.upstreamStatus) ? (failure?.upstreamStatus as number) : null,
    reason: failure?.reason || "stage_failure",
    exception_type: failure?.exceptionType || null,
    token_shape: failure?.tokenShape || null,
    identity_shape: identityShape,
    observed_at: observedAt,
  };
}

export const failureOutcome = (diagnostic: FailureDiagnostic): string =>
  "failed_" + diagnostic.stage + (diagnostic.http_status ? "_" + diagnostic.http_status : "");
