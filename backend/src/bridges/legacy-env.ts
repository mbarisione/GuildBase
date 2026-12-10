import type { AssetStore } from "../shared/application/assets.ts";
import type { CoreDeps } from "../shared/application/core-deps.ts";
import { createFetchClients, type HttpClient } from "../shared/application/http-client.ts";
import type { JsonWebKeyData, JwksSource } from "../shared/application/jwks.ts";
import type { SqlDatabase } from "../shared/application/sql.ts";
import { parseConfig, type Config } from "../shared/config.ts";

export interface LegacyContext {
  waitUntil(task: Promise<unknown>): void;
}

export interface LegacyEnv extends Config {
  DB?: SqlDatabase | undefined;
  ASSETS?: AssetStore | undefined;
  TEST_GAME_FETCH?: HttpClient | undefined;
  TEST_AUCTION_FETCH?: HttpClient | undefined;
  TEST_TELEGRAM_FETCH?: HttpClient | undefined;
  TEST_COLLECTION_FETCH?: HttpClient | undefined;
  TEST_BNET_FETCH?: HttpClient | undefined;
  TEST_COLLECTION_KEYS?: readonly JsonWebKeyData[] | undefined;
  [binding: string]: unknown;
}

export interface LegacyCoreOptions {
  readonly background?: LegacyContext | null | undefined;
  readonly jwks?: JwksSource | undefined;
}

const staticJwks = (keys: readonly JsonWebKeyData[]): JwksSource => ({ keys: async () => keys });

export function toLegacyEnv(core: CoreDeps): LegacyEnv {
  return {
    ...core.config,
    DB: core.db,
    ASSETS: core.assets,
    TEST_GAME_FETCH: core.http.game,
    TEST_AUCTION_FETCH: core.http.auction,
    TEST_TELEGRAM_FETCH: core.http.telegram,
    TEST_COLLECTION_FETCH: core.http.collection,
    TEST_BNET_FETCH: core.http.battlenet,
  };
}

export function coreFromLegacyEnv(env: LegacyEnv, options: LegacyCoreOptions = {}): CoreDeps {
  return {
    config: parseConfig(env),
    db: env.DB,
    assets: env.ASSETS,
    http: createFetchClients({
      battlenet: env.TEST_BNET_FETCH || undefined,
      game: env.TEST_GAME_FETCH || undefined,
      collection: env.TEST_COLLECTION_FETCH || undefined,
      auction: env.TEST_AUCTION_FETCH || undefined,
      telegram: env.TEST_TELEGRAM_FETCH || undefined,
    }),
    jwks: options.jwks ?? (env.TEST_COLLECTION_KEYS ? staticJwks(env.TEST_COLLECTION_KEYS) : undefined),
    background: options.background?.waitUntil ? options.background : undefined,
  };
}

export const legacyContext = (core: CoreDeps): LegacyContext | null => core.background ?? null;
