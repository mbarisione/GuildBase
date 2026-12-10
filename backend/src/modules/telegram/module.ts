import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import { cleanup } from "./application/cleanup.ts";
import type { TelegramDeps } from "./application/deps.ts";
import { drain } from "./application/drain.ts";
import { enqueue, enqueueWithdrawal } from "./application/enqueue.ts";
import { proposalStatus } from "./application/proposal-status.ts";
import type { TelegramApi } from "./application/public.ts";
import { configuredTelegram } from "./domain/configuration.ts";
import { createBotApi } from "./infrastructure/bot-api.ts";
import { createGameData } from "./infrastructure/game-data.ts";
import { createTelegramLegacySlot } from "./infrastructure/legacy-slot.ts";
import { createTelegramRepository } from "./infrastructure/repository.ts";
import { unavailableDatabase } from "./infrastructure/unavailable-database.ts";

export function createTelegramModule(core: CoreDeps): ModuleInstance<TelegramApi> {
  const deps: TelegramDeps = {
    config: core.config,
    repository: createTelegramRepository(core.db ?? unavailableDatabase),
    bot: createBotApi(core.http.telegram),
    game: createGameData(core.http.game, core.config),
  };
  return {
    api: {
      configured: () => configuredTelegram(deps.config) !== null,
      enqueue: (sink, actor, body, path, now) => enqueue(deps, sink, actor, body, path, now),
      enqueueWithdrawal: (sink, actor, body, now) => enqueueWithdrawal(deps, sink, actor, body, now),
      readProposal: (id) => deps.repository.readProposal(id),
      status: proposalStatus,
      drain: (now) => drain(deps, now),
      cleanup: (now) => cleanup(deps, now),
    },
  };
}

export const telegramLegacySlot = createTelegramLegacySlot((core) => createTelegramModule(core).api);

export { createTelegramLegacySlot };
