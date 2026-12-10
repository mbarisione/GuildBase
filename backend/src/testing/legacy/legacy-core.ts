import { coreFromLegacyEnv, toLegacyEnv, type LegacyContext, type LegacyEnv } from "../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../shared/application/core-deps.ts";
import { fixedJwks } from "../fakes.ts";

export const legacyCore = (env: LegacyEnv, ctx?: LegacyContext | null): CoreDeps =>
  coreFromLegacyEnv(env, {
    background: ctx,
    jwks: env.TEST_COLLECTION_KEYS ? fixedJwks(env.TEST_COLLECTION_KEYS) : undefined,
  });

export const legacyEnv = (env: LegacyEnv, ctx?: LegacyContext | null): LegacyEnv => toLegacyEnv(legacyCore(env, ctx));
