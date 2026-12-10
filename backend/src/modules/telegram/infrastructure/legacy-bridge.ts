import Telegram from "../../../../telegram.mjs";
import { toLegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { TelegramApi } from "../application/public.ts";

export function createTelegramBridge(core: CoreDeps): TelegramApi {
  const env = toLegacyEnv(core);
  return {
    configured: () => Telegram.configured(env),
    enqueue: (sink, actor, body, path, now) => Telegram.enqueue(sink, env, actor, body, path, now),
    enqueueWithdrawal: (sink, actor, body, now) => Telegram.enqueueWithdrawal(sink, env, actor, body, now),
    readProposal: (id) => Telegram.readProposal(env, id),
    status: (proposal, now) => Telegram.status(proposal, now),
    drain: (now) => Telegram.drain(env, now),
    cleanup: (now) => Telegram.cleanup(env, now),
  };
}
