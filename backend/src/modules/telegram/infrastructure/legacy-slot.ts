import type { TelegramSlot } from "../../../../legacy-registry.mjs";
import { coreFromLegacyEnv, type LegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { TelegramApi } from "../application/public.ts";
import { createTelegramApi } from "./telegram-api.ts";

export function createTelegramLegacySlot(build: (core: CoreDeps) => TelegramApi): TelegramSlot {
  const api = (env: LegacyEnv) => build(coreFromLegacyEnv(env));
  return {
    configured: (env) => api(env).configured(),
    enqueue: (sink, env, actor, body, path, now) => api(env).enqueue(sink, actor, body, path, now),
    enqueueWithdrawal: (sink, env, actor, body, now) => api(env).enqueueWithdrawal(sink, actor, body, now),
    readProposal: (env, id) => api(env).readProposal(id),
    status: (proposal, now = new Date()) => api({}).status(proposal, now),
    drain: (env, now = new Date()) => api(env).drain(now),
    cleanup: (env, now) => api(env).cleanup(now),
  };
}

export const telegramLegacySlot: TelegramSlot | null = createTelegramLegacySlot(createTelegramApi);
