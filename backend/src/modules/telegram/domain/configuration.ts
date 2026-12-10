export interface TelegramSettings {
  readonly TELEGRAM_ENABLED?: string | undefined;
  readonly TELEGRAM_BOT_TOKEN?: string | undefined;
  readonly TELEGRAM_CHAT_ID?: string | undefined;
  readonly TELEGRAM_CHAT_TYPE?: string | undefined;
}

export interface ConfiguredTelegram {
  readonly botToken: string;
  readonly chatId: string;
  readonly chatType: string;
}

const BOT_TOKEN = /^\d+:[A-Za-z0-9_-]{20,}$/;
const CHAT_ID = /^-\d+$/;
const CHAT_TYPES: readonly (string | undefined)[] = ["group", "supergroup", "channel"];

export function configuredTelegram(settings: TelegramSettings): ConfiguredTelegram | null {
  const { TELEGRAM_BOT_TOKEN: botToken, TELEGRAM_CHAT_ID: chatId, TELEGRAM_CHAT_TYPE: chatType } = settings;
  if (
    settings.TELEGRAM_ENABLED === "true" &&
    BOT_TOKEN.test(botToken || "") &&
    CHAT_ID.test(chatId || "") &&
    CHAT_TYPES.includes(chatType)
  )
    return { botToken: botToken as string, chatId: chatId as string, chatType: chatType as string };
  return null;
}

export const GROUP_PATHS: ReadonlySet<string> = new Set([
  "/propose",
  "/reserve",
  "/leave",
  "/cancel",
  "/change-dungeon",
  "/edit-proposal",
  "/enrollment",
  "/suggested-time",
  "/admin/correct",
]);
