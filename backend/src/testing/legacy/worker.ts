import { createApp } from "../../app.ts";
import type { LegacyContext, LegacyEnv } from "../../bridges/legacy-env.ts";
import { composeApp } from "../../composition.ts";
import { createWorkerHandlers } from "../../platform/workers/handlers.ts";
import { legacyCore } from "./legacy-core.ts";

export async function handle(
  request: Request,
  env: LegacyEnv,
  now: Date = new Date(),
  ctx: LegacyContext | null = null,
): Promise<Response> {
  return createApp(composeApp(legacyCore(env, ctx)))(request, { now });
}

export async function cleanup(env: LegacyEnv, now: Date = new Date()): Promise<void> {
  await composeApp(legacyCore(env)).apis.maintenance.cleanup(now);
}

const handlers = createWorkerHandlers<LegacyEnv>((env, ctx) => legacyCore(env, ctx));

export default { fetch: handlers.fetch, scheduled: handlers.scheduled };
