import { GITHUB_REPOSITORY } from "./job.ts";

export const GITHUB_ISSUER = "https://token.actions.githubusercontent.com";
export const GITHUB_JWKS_URL = `${GITHUB_ISSUER}/.well-known/jwks`;
const REPOSITORY_ID = "1477827028";
const REPOSITORY_OWNER_ID = "161491242";
const EVENTS = ["schedule", "workflow_dispatch"];
const MAX_LIFETIME_SECONDS = 600;
const CLOCK_SKEW_SECONDS = 30;
const MAX_TOKEN_LENGTH = 12000;
const BEARER = /^Bearer ([A-Za-z0-9_.-]+)$/;

export interface JwtHeader {
  readonly alg?: unknown;
  readonly kid?: string;
}

export interface JwtClaims {
  readonly iss?: unknown;
  readonly aud?: unknown;
  readonly repository?: unknown;
  readonly repository_id?: unknown;
  readonly repository_owner_id?: unknown;
  readonly ref?: unknown;
  readonly workflow_ref?: unknown;
  readonly event_name?: unknown;
  readonly run_id?: unknown;
  readonly exp?: unknown;
  readonly iat?: unknown;
  readonly nbf?: unknown;
}

export interface ExpectedIdentity {
  readonly audience: string;
  readonly ref: string;
  readonly nowSeconds: number;
}

export function bearerToken(authorization: string | null): string | null {
  const token = authorization?.match(BEARER)?.[1];
  return token && token.length <= MAX_TOKEN_LENGTH ? token : null;
}

export function expectedIdentity(appUrl: string, collectionRef: string | undefined, nowMs: number): ExpectedIdentity {
  const ref = "refs/heads/" + (collectionRef || "main");
  return { audience: new URL(appUrl).origin + "/collection", ref, nowSeconds: nowMs / 1000 };
}

export function claimsAreValid(header: JwtHeader, claims: JwtClaims, expected: ExpectedIdentity): boolean {
  const { audience, ref, nowSeconds } = expected;
  const exp = Number(claims.exp);
  const iat = Number(claims.iat);
  return !(
    header.alg !== "RS256" ||
    !header.kid ||
    claims.iss !== GITHUB_ISSUER ||
    claims.aud !== audience ||
    claims.repository !== GITHUB_REPOSITORY ||
    String(claims.repository_id) !== REPOSITORY_ID ||
    String(claims.repository_owner_id) !== REPOSITORY_OWNER_ID ||
    claims.ref !== ref ||
    claims.workflow_ref !== `${GITHUB_REPOSITORY}/.github/workflows/update.yml@${ref}` ||
    !EVENTS.includes(claims.event_name as string) ||
    !/^\d+$/.test(String(claims.run_id)) ||
    !(exp > nowSeconds && iat <= nowSeconds + CLOCK_SKEW_SECONDS && exp - iat <= MAX_LIFETIME_SECONDS) ||
    Number(claims.nbf) > nowSeconds + CLOCK_SKEW_SECONDS
  );
}
