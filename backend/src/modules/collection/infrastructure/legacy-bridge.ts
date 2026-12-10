import Collection from "../../../../collection.mjs";
import { legacyContext, toLegacyEnv, type LegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { JwksSource } from "../../../shared/application/jwks.ts";
import type { CollectionApi } from "../application/public.ts";

const PIPELINE_PREFIX = "/collection/pipeline/";

async function withSigningKeys(env: LegacyEnv, jwks: JwksSource): Promise<LegacyEnv> {
  try {
    return { ...env, TEST_COLLECTION_KEYS: await jwks.keys() };
  } catch (error) {
    return Object.defineProperty({ ...env }, "TEST_COLLECTION_KEYS", {
      enumerable: true,
      get() {
        throw error;
      },
    });
  }
}

export function createCollectionBridge(core: CoreDeps): CollectionApi {
  const env = toLegacyEnv(core);
  const routed = (request: Request): Promise<LegacyEnv> | LegacyEnv =>
    core.jwks && request.headers.has("Authorization") && new URL(request.url).pathname.startsWith(PIPELINE_PREFIX)
      ? withSigningKeys(env, core.jwks)
      : env;
  return {
    route: async (request) => Collection.route(request, await routed(request), legacyContext(core)),
    snapshotResponse: (name, headers) => Collection.snapshotResponse(env, name, headers),
    publishedVersion: () => Collection.publishedVersion(env),
    cleanup: (now) => Collection.cleanup(env, now),
  };
}
