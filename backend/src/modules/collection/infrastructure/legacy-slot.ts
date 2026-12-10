import type { CollectionSlot } from "../../../../legacy-registry.mjs";
import { registryAccounts } from "../../../bridges/legacy-accounts.ts";
import { coreFromLegacyEnv, type LegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { AccountsApi } from "../../accounts/application/public.ts";
import type { CollectionApi } from "../application/public.ts";

export function createCollectionLegacySlot(
  build: (core: CoreDeps, accounts: AccountsApi) => CollectionApi,
): CollectionSlot {
  const api = (env: LegacyEnv, ctx?: Parameters<CollectionSlot["route"]>[2]) =>
    build(coreFromLegacyEnv(env, { background: ctx }), registryAccounts(env));
  return {
    route: (request, env, ctx) => api(env, ctx).route(request, { now: new Date(), cors: {} }),
    snapshotResponse: (env, name, headers) => api(env).snapshotResponse(name, headers),
    publishedVersion: (env) => api(env).publishedVersion(),
    cleanup: (env, now = new Date()) => api(env).cleanup(now),
  };
}

export const collectionLegacySlot: CollectionSlot | null = null;
