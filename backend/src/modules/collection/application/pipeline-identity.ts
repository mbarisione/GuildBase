import type { JsonWebKeyData } from "../../../shared/application/jwks.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { identityUnverified } from "../domain/messages.ts";
import {
  bearerToken,
  claimsAreValid,
  expectedIdentity,
  type JwtClaims,
  type JwtHeader,
} from "../domain/pipeline-claims.ts";
import type { CollectionDeps } from "./ports.ts";

type IdentityPhase = "token" | "claims" | "keys" | "signature";

const decode = (segment: string): Uint8Array =>
  Uint8Array.from(atob(segment.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

const decodeJson = <T>(segment: string): T => JSON.parse(new TextDecoder().decode(decode(segment))) as T;

export async function pipelineIdentity(
  { config, jwks, verifyRs256 }: Pick<CollectionDeps, "config" | "jwks" | "verifyRs256">,
  request: Request,
): Promise<string> {
  let phase: IdentityPhase = "token";
  const token = bearerToken(request.headers.get("Authorization"));
  try {
    if (!token) throw new Error("missing token");
    const parts = token.split(".");
    const [encodedHeader = "", encodedClaims = "", encodedSignature = ""] = parts;
    if (parts.length !== 3) throw new Error("malformed token");
    const header = decodeJson<JwtHeader>(encodedHeader);
    const claims = decodeJson<JwtClaims>(encodedClaims);
    phase = "claims";
    const expected = expectedIdentity(config.APP_URL ?? "", config.COLLECTION_REF, Date.now());
    if (!claimsAreValid(header, claims, expected)) throw new Error("invalid claims");
    phase = "keys";
    const keys: readonly JsonWebKeyData[] = await jwks.keys(header.kid);
    const jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
    if (!jwk) throw new Error("unknown key");
    phase = "signature";
    const signed = new TextEncoder().encode(encodedHeader + "." + encodedClaims);
    if (!(await verifyRs256(jwk, decode(encodedSignature), signed))) throw new Error("bad signature");
    return String(claims.run_id);
  } catch {
    throw new AppError(401, identityUnverified(phase));
  }
}
