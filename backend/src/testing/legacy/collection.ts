import type { LegacyContext, LegacyEnv } from "../../bridges/legacy-env.ts";
import { composeApp } from "../../composition.ts";
import { claim, finish, requestRefresh, status, type FinishBody } from "../../modules/collection/application/jobs.ts";
import { pipelineIdentity } from "../../modules/collection/application/pipeline-identity.ts";
import { createCollectionDeps } from "../../modules/collection/infrastructure/collection-deps.ts";
import { legacyCore } from "./legacy-core.ts";

const collection = (env: LegacyEnv, ctx?: LegacyContext | null) => composeApp(legacyCore(env, ctx)).apis.collection;
const deps = (env: LegacyEnv, ctx?: LegacyContext | null) => createCollectionDeps(legacyCore(env, ctx));

export default {
  claim: (env: LegacyEnv, runId: string, requested: string | null, createdAt?: string | null) =>
    claim(deps(env), runId, requested, createdAt),
  cleanup: (env: LegacyEnv, now: Date = new Date()) => collection(env).cleanup(now),
  finish: (env: LegacyEnv, runId: string, body: Record<string, unknown>) =>
    finish(deps(env), runId, body as FinishBody),
  pipelineIdentity: (request: Request, env: LegacyEnv) => pipelineIdentity(deps(env), request),
  publishedVersion: (env: LegacyEnv) => collection(env).publishedVersion(),
  requestRefresh: (env: LegacyEnv, ctx?: LegacyContext | null) => requestRefresh(deps(env, ctx)),
  route: (request: Request, env: LegacyEnv, ctx?: LegacyContext | null) =>
    collection(env, ctx).route(request, { now: new Date(), cors: {} }),
  snapshotResponse: (env: LegacyEnv, name: string, headers?: Headers) =>
    collection(env).snapshotResponse(name, headers),
  status: (env: LegacyEnv, requestId?: string | null) => status(deps(env), requestId),
};
