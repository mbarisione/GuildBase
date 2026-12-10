import type { LegacyContext, LegacyEnv } from "./src/bridges/legacy-env.ts";

declare const Collection: {
  route(request: Request, env: LegacyEnv, ctx?: LegacyContext | null): Promise<Response | null>;
  requestRefresh(env: LegacyEnv, ctx?: LegacyContext | null): Promise<{ job: unknown; shared: boolean }>;
  claim(
    env: LegacyEnv,
    runId: string,
    requested: string | null,
    createdAt?: string | null,
  ): Promise<{ collect: boolean; job?: unknown }>;
  finish(env: LegacyEnv, runId: string, body: Record<string, unknown>): Promise<{ job: unknown }>;
  status(env: LegacyEnv, requestId?: string | null): Promise<{ job: unknown }>;
  pipelineIdentity(request: Request, env: LegacyEnv): Promise<string>;
  snapshotResponse(env: LegacyEnv, name: string, headers?: Headers): Promise<Response | null>;
  publishedVersion(env: LegacyEnv): Promise<string | null>;
  cleanup(env: LegacyEnv, now?: Date): Promise<void>;
};
export default Collection;
