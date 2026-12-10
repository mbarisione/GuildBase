import type { Rs256Verifier } from "../application/ports.ts";

interface RsaPublicJwk {
  kty: string;
  kid?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
}

type Bytes = Parameters<typeof crypto.subtle.verify>[2];

const ALGORITHM = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

export const verifyRs256: Rs256Verifier = async (jwk, signature, data) => {
  const key = await crypto.subtle.importKey("jwk", jwk as RsaPublicJwk, ALGORITHM, false, ["verify"]);
  return crypto.subtle.verify(ALGORITHM.name, key, signature as Bytes, data as Bytes);
};
