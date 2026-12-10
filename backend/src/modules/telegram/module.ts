import type { CoreDeps } from "../../shared/application/core-deps.ts";
import type { ModuleInstance } from "../../shared/application/module-instance.ts";
import type { TelegramApi } from "./application/public.ts";
import { createTelegramApi } from "./infrastructure/telegram-api.ts";

export function createTelegramModule(core: CoreDeps): ModuleInstance<TelegramApi> {
  return { api: createTelegramApi(core) };
}

export { createTelegramLegacySlot, telegramLegacySlot } from "./infrastructure/legacy-slot.ts";
