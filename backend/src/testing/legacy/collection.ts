import Collection from "../../../collection.mjs";
import type { LegacyContext, LegacyEnv } from "../../bridges/legacy-env.ts";
import { composeApp } from "../../composition.ts";
import { legacyCore, legacyEnv } from "./legacy-core.ts";

const collection = (env: LegacyEnv, ctx?: LegacyContext | null) => composeApp(legacyCore(env, ctx)).apis.collection;

export default {
  claim: (env: LegacyEnv, runId: string, requested: string | null, createdAt?: string | null) =>
    Collection.claim(legacyEnv(env), runId, requested, createdAt),
  cleanup: (env: LegacyEnv, now: Date = new Date()) => collection(env).cleanup(now),
  finish: (env: LegacyEnv, runId: string, body: Record<string, unknown>) =>
    Collection.finish(legacyEnv(env), runId, body),
  pipelineIdentity: (request: Request, env: LegacyEnv) =>
    Collection.pipelineIdentity(request, { ...legacyEnv(env), TEST_COLLECTION_KEYS: env.TEST_COLLECTION_KEYS }),
  publishedVersion: (env: LegacyEnv) => collection(env).publishedVersion(),
  requestRefresh: (env: LegacyEnv, ctx?: LegacyContext | null) =>
    Collection.requestRefresh(legacyEnv(env, ctx), ctx?.waitUntil ? ctx : null),
  route: (request: Request, env: LegacyEnv, ctx?: LegacyContext | null) =>
    collection(env, ctx).route(request, { now: new Date(), cors: {} }),
  snapshotResponse: (env: LegacyEnv, name: string, headers?: Headers) =>
    collection(env).snapshotResponse(name, headers),
  status: (env: LegacyEnv, requestId?: string | null) => Collection.status(legacyEnv(env), requestId),
};
