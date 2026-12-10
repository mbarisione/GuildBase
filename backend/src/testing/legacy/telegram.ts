import type { LegacyEnv } from "../../bridges/legacy-env.ts";
import { composeApp } from "../../composition.ts";
import { announcement } from "../../modules/telegram/application/announcement.ts";
import type { Catalog, Roster } from "../../modules/telegram/application/ports.ts";
import type { TelegramProposal } from "../../modules/telegram/application/public.ts";
import { legacyCore } from "./legacy-core.ts";

const telegram = (env: LegacyEnv) => composeApp(legacyCore(env)).apis.telegram;

export default {
  cleanup: (env: LegacyEnv, now: Date) => telegram(env).cleanup(now),
  drain: (env: LegacyEnv, now?: Date) => telegram(env).drain(now),
  message: (proposal: TelegramProposal, roster: unknown, catalog: unknown, base?: string, now?: Date) =>
    announcement(proposal, roster as Roster, catalog as Catalog, base, now),
  readProposal: (env: LegacyEnv, id: string) => telegram(env).readProposal(id),
  status: (proposal: TelegramProposal | null, now?: Date) => telegram({}).status(proposal, now),
};
