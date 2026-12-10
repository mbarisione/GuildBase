import type { Config } from "../../../shared/config.ts";
import type { TokenKind, TokenSealer } from "../application/ports.ts";

const base64 = (bytes: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (value: string): Uint8Array => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

async function importKey(hex: string | undefined) {
  if (!hex) throw new TypeError("BNET_TOKEN_KEY is not configured");
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(hex.match(/../g) as RegExpMatchArray, (byte) => parseInt(byte, 16)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}

const additionalData = (accountId: string, kind: TokenKind): Uint8Array =>
  new TextEncoder().encode(`${accountId}|${kind}|1`);

/** Fills the array with random bytes and returns it, like `crypto.getRandomValues`. Tests inject a fixed one. */
export type FillRandom = (bytes: Uint8Array) => Uint8Array;

const fillWithRandomBytes: FillRandom = (bytes) => crypto.getRandomValues(bytes);

export function createTokenSealer(
  config: Pick<Config, "BNET_TOKEN_KEY">,
  fillRandom: FillRandom = fillWithRandomBytes,
): TokenSealer {
  return {
    seal: async (accountId, kind, value) => {
      const key = await importKey(config.BNET_TOKEN_KEY);
      const iv = fillRandom(new Uint8Array(12));
      const body = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: additionalData(accountId, kind) },
        key,
        new TextEncoder().encode(value),
      );
      return base64(iv) + "." + base64(body);
    },
    open: async (accountId, kind, cipher) => {
      const key = await importKey(config.BNET_TOKEN_KEY);
      const [iv, body] = cipher.split(".").map(fromBase64);
      return new TextDecoder().decode(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: iv as Uint8Array, additionalData: additionalData(accountId, kind) },
          key,
          body as Uint8Array,
        ),
      );
    },
  };
}
