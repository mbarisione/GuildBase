// Shared, strictly checked HTTP/authentication boundary for /claim and /finish.
import { createLocalJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify } from "jose";
import type { JWK } from "jose";
import { backendConfig } from "./config.mjs";
const REPO = "mbarisione/GuildBase",
  ISSUER = "https://token.actions.githubusercontent.com";
export interface CollectionAuthConfig {
  readonly APP_URL?: string | URL;
  readonly COLLECTION_REF?: string;
  readonly TEST_COLLECTION_KEYS?: readonly JWK[];
}
// Numeric identifiers retain phase-2 coercion, then become normalized strings.
export interface ValidatedCollectionClaims {
  readonly iss: typeof ISSUER;
  readonly aud: string;
  readonly repository: typeof REPO;
  readonly repository_id: "1477827028";
  readonly repository_owner_id: "161491242";
  readonly ref: string;
  readonly workflow_ref: string;
  readonly event_name: "schedule" | "workflow_dispatch";
  readonly run_id: string;
  readonly iat: number;
  readonly exp: number;
  readonly nbf?: number;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function collectionKeys(value: unknown): JWK[] {
  if (!Array.isArray(value) || !value.every(isRecord)) throw Error();
  // JOSE remains the runtime authority for JWK contents, usage and algorithm.
  return value;
}
// This type denotes untrusted HTTP JSON, not a validated claim/finish command.
export type CollectionCallbackBody = unknown;
export async function readPipelineBody(request: Request): Promise<CollectionCallbackBody> {
  const raw = await request.text();
  if (raw.length > 5500000) throw Object.assign(Error("Snapshot fuori limite."), { status: 413 });
  const body: unknown = JSON.parse(raw);
  return body;
}
let keyCache: { at: number; keys: JWK[] } = { at: 0, keys: [] };
export async function pipelineIdentity(request: Request, input: CollectionAuthConfig): Promise<string> {
  const env: CollectionAuthConfig = backendConfig(input, "collection");
  let phase = "token";
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1];
  try {
    if (!token || token.length > 12000) throw Error();
    // Decoding is only an early rejection filter. No identity is accepted until
    // jwtVerify authenticates these exact bytes with the pinned issuer's keys.
    const header = decodeProtectedHeader(token),
      claims = decodeJwt(token);
    phase = "claims";
    const ref = "refs/heads/" + env.COLLECTION_REF,
      aud = new URL(String(env.APP_URL)).origin + "/collection",
      now = Date.now() / 1000;
    if (
      header.alg !== "RS256" ||
      typeof header.kid !== "string" ||
      !header.kid ||
      claims.iss !== ISSUER ||
      claims.aud !== aud ||
      claims.repository !== REPO ||
      String(claims.repository_id) !== "1477827028" ||
      String(claims.repository_owner_id) !== "161491242" ||
      claims.ref !== ref ||
      claims.workflow_ref !== REPO + "/.github/workflows/update.yml@" + ref ||
      (claims.event_name !== "schedule" && claims.event_name !== "workflow_dispatch") ||
      !/^\d+$/.test(String(claims.run_id)) ||
      typeof claims.exp !== "number" ||
      !Number.isFinite(claims.exp) ||
      typeof claims.iat !== "number" ||
      !Number.isFinite(claims.iat) ||
      !(claims.exp > now && claims.exp > claims.iat && claims.iat <= now + 30 && claims.exp - claims.iat <= 600) ||
      (claims.nbf !== undefined &&
        (typeof claims.nbf !== "number" || !Number.isFinite(claims.nbf) || claims.nbf > now + 30))
    )
      throw Error();
    phase = "keys";
    let keys = env.TEST_COLLECTION_KEYS ? collectionKeys(env.TEST_COLLECTION_KEYS) : undefined;
    if (!keys) {
      if (Date.now() - keyCache.at > 3600000 || !keyCache.keys.some((k) => k.kid === header.kid)) {
        // Cloudflare extends the standard DOM RequestInit; keep that extension
        // local instead of requiring platform types throughout the JS backend.
        const options: RequestInit & { cf: { cacheTtl: number } } = {
          signal: AbortSignal.timeout(10000),
          cf: { cacheTtl: 3600 },
        };
        const r = await fetch(ISSUER + "/.well-known/jwks", options);
        if (!r.ok) throw Error();
        const document: unknown = await r.json();
        if (!isRecord(document)) throw Error();
        keyCache = { at: Date.now(), keys: collectionKeys(document.keys) };
      }
      keys = keyCache.keys;
    }
    if (!Array.isArray(keys) || !keys.some((k) => k.kid === header.kid && k.kty === "RSA")) throw Error();
    phase = "signature";
    await jwtVerify(token, createLocalJWKSet({ keys }), {
      issuer: ISSUER,
      audience: aud,
      algorithms: ["RS256"],
      requiredClaims: [
        "iss",
        "aud",
        "exp",
        "iat",
        "repository",
        "repository_id",
        "repository_owner_id",
        "ref",
        "workflow_ref",
        "event_name",
        "run_id",
      ],
      currentDate: new Date(now * 1000),
      // Preserve 30 seconds for nbf/future iat. The explicit checks above keep
      // expiration strict (no grace) and lifetime at most 600 seconds.
      clockTolerance: 30,
    });
    const validated: ValidatedCollectionClaims = {
      iss: ISSUER,
      aud,
      repository: REPO,
      repository_id: "1477827028",
      repository_owner_id: "161491242",
      ref,
      workflow_ref: REPO + "/.github/workflows/update.yml@" + ref,
      event_name: claims.event_name,
      run_id: String(claims.run_id),
      iat: claims.iat,
      exp: claims.exp,
      ...(claims.nbf === undefined ? {} : { nbf: claims.nbf }),
    };
    return validated.run_id;
  } catch (_) {
    throw Object.assign(Error("Identit\u00e0 della raccolta non verificata (" + phase + ")."), { status: 401 });
  }
}
