import { z } from "zod";

const text = z.string().optional().catch(undefined);

const configSchema = z.object({
  ALLOWED_ORIGINS: text,
  APP_URL: text,
  ROSTER_URL: text,
  CATALOG_URL: text,
  GUILDBASE_ENV: text,
  ISOLATED_GAME_DATA: text,
  ORGANIZER_KEY: text,
  ORGANIZERS_ENABLED: text,
  BLIZZARD_CLIENT_ID: text,
  BLIZZARD_CLIENT_SECRET: text,
  BNET_TOKEN_KEY: text,
  TELEGRAM_ENABLED: text,
  TELEGRAM_BOT_TOKEN: text,
  TELEGRAM_CHAT_ID: text,
  TELEGRAM_CHAT_TYPE: text,
  COLLECTION_ENABLED: text,
  COLLECTION_REF: text,
  GITHUB_COLLECTION_TOKEN: text,
  PUBLIC_ORIGIN: text,
  TRUSTED_CLIENT_IP_HEADER: text,
  TEST_ROSTER: z.unknown().optional(),
  TEST_CATALOG: z.unknown().optional(),
  TEST_APP_URL: text,
});

export type Config = z.infer<typeof configSchema>;

export const CONFIG_BINDINGS = Object.keys(configSchema.shape) as (keyof Config)[];

export function parseConfig(bindings: Readonly<Record<string, unknown>>): Config {
  return configSchema.parse(bindings);
}
