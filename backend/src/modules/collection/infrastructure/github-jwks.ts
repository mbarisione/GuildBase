import { createFetchClient, type HttpClient } from "../../../shared/application/http-client.ts";
import type { JsonWebKeyData, JwksSource } from "../../../shared/application/jwks.ts";
import { HOUR_MS } from "../../../shared/domain/constants.ts";
import { GITHUB_JWKS_URL } from "../domain/pipeline-claims.ts";

const FETCH_TIMEOUT_MS = 10_000;

export interface CachedJwksOptions {
  readonly http?: HttpClient;
  readonly now?: () => number;
}

export function createCachedJwks({ http = createFetchClient(), now = Date.now }: CachedJwksOptions = {}): JwksSource {
  let cache: { at: number; keys: readonly JsonWebKeyData[] } = { at: 0, keys: [] };
  return {
    async keys(kid) {
      if (now() - cache.at > HOUR_MS || !cache.keys.some((key) => key.kid === kid)) {
        const response = await http(GITHUB_JWKS_URL, {
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          cf: { cacheTtl: 3600 },
        });
        if (!response.ok) throw new Error("GitHub signing keys unavailable");
        const { keys } = (await response.json()) as { keys?: unknown };
        if (!Array.isArray(keys)) throw new Error("GitHub signing keys malformed");
        cache = { at: now(), keys: keys as JsonWebKeyData[] };
      }
      return cache.keys;
    },
  };
}

export const githubJwks: JwksSource = createCachedJwks();
