import { randomToken, sha256Hex } from "../../../shared/infrastructure/web-crypto.ts";
import type { AccountsCrypto } from "../application/ports.ts";

export function createAccountsCrypto(): AccountsCrypto {
  return { sha256: sha256Hex, token: () => randomToken(), uuid: () => crypto.randomUUID() };
}
