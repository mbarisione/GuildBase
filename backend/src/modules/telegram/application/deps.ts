import type { Config } from "../../../shared/config.ts";
import type { BotApi, GameData, TelegramRepository } from "./ports.ts";

export interface TelegramDeps {
  readonly config: Config;
  readonly repository: TelegramRepository;
  readonly bot: BotApi;
  readonly game: GameData;
}
