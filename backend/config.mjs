// Deployment names stay unchanged. Project only the settings each service uses;
// never serialize configuration or include supplied values in validation errors.
export const BACKEND_DEFAULTS = Object.freeze({
  ALLOWED_ORIGINS: "https://mbarisione.github.io",
  ROSTER_URL: "https://mbarisione.github.io/GuildBase/data/site.json",
  CATALOG_URL: "https://mbarisione.github.io/GuildBase/data/dungeons.json",
  COLLECTION_REF: "main",
});
export const DEFAULT_APP_URL = "https://guildbase-api.personal-migration.workers.dev/app/";
const CFG_ACCOUNT = [
  "DB",
  "BLIZZARD_CLIENT_ID",
  "BLIZZARD_CLIENT_SECRET",
  "BNET_TOKEN_KEY",
  "ORGANIZERS_ENABLED",
  "ORGANIZER_KEY",
  "ROSTER_URL",
  "TEST_BNET_FETCH",
  "TEST_ROSTER",
];
const CFG_TELEGRAM = [
  "DB",
  "APP_URL",
  "GUILDBASE_ENV",
  "TELEGRAM_ENABLED",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "TELEGRAM_CHAT_TYPE",
  "ROSTER_URL",
  "CATALOG_URL",
  "TEST_APP_URL",
  "TEST_ROSTER",
  "TEST_CATALOG",
  "TEST_GAME_FETCH",
  "TEST_TELEGRAM_FETCH",
];
const CFG_SCOPES = {
  account: CFG_ACCOUNT,
  telegram: CFG_TELEGRAM,
  // These routes reuse account authorization and ownership verification.
  collection: [
    ...CFG_ACCOUNT,
    "APP_URL",
    "GUILDBASE_ENV",
    "COLLECTION_ENABLED",
    "COLLECTION_REF",
    "GITHUB_COLLECTION_TOKEN",
    "TEST_COLLECTION_FETCH",
    "TEST_COLLECTION_KEYS",
  ],
  auction: [...CFG_ACCOUNT, "TEST_AUCTION_FETCH"],
};
CFG_SCOPES.worker = [
  ...new Set([
    ...Object.values(CFG_SCOPES).flat(),
    "ASSETS",
    "ALLOWED_ORIGINS",
    "CATALOG_URL",
    "ISOLATED_GAME_DATA",
    "LEGACY_AUTH_ENABLED",
    "TEST_CATALOG",
    "TEST_GAME_FETCH",
  ]),
];
export const BACKEND_FIELDS = Object.freeze([...CFG_SCOPES.worker]);
const CFG_FLAGS = [
  "ORGANIZERS_ENABLED",
  "COLLECTION_ENABLED",
  "TELEGRAM_ENABLED",
  "ISOLATED_GAME_DATA",
  "LEGACY_AUTH_ENABLED",
];
function configurationError(field) {
  return Object.assign(Error("Configurazione backend non valida: " + field + "."), { status: 503 });
}
export function backendConfig(env = {}, scope = "worker") {
  if (!Object.hasOwn(CFG_SCOPES, scope)) throw configurationError("scope");
  const config = {};
  for (const key of CFG_SCOPES[scope]) {
    if (env[key] !== undefined) config[key] = env[key];
    if (Object.hasOwn(BACKEND_DEFAULTS, key)) {
      // ROSTER_URL also opts isolated previews into a remote source. Preserve
      // absence; apply its effective fallback only at roster-reading call sites.
      if (key === "ROSTER_URL" && !env[key]) continue;
      config[key] = env[key] || BACKEND_DEFAULTS[key];
      if (typeof config[key] !== "string") throw configurationError(key);
      if (key.endsWith("_URL")) {
        try {
          new URL(config[key]);
        } catch (_) {
          throw configurationError(key);
        }
      }
    }
    // Existing flags are deliberately exact strings: boolean true, "TRUE" and
    // "1" must not enable an integration that was previously disabled.
    if (CFG_FLAGS.includes(key)) config[key] = env[key] === "true" ? "true" : "false";
  }
  if (config.DB && (typeof config.DB.prepare !== "function" || typeof config.DB.batch !== "function"))
    throw configurationError("DB");
  if (config.ASSETS && typeof config.ASSETS.fetch !== "function") throw configurationError("ASSETS");
  return Object.freeze(config);
}
export function rosterURL(env) {
  return env.ROSTER_URL || BACKEND_DEFAULTS.ROSTER_URL;
}
export function allowedOrigins(env) {
  return backendConfig(env)
    .ALLOWED_ORIGINS.split(",")
    .map((value) => value.trim());
}
export function accountConfigured(env) {
  const c = backendConfig(env, "account");
  return !!(
    typeof c.BLIZZARD_CLIENT_ID === "string" &&
    c.BLIZZARD_CLIENT_ID &&
    typeof c.BLIZZARD_CLIENT_SECRET === "string" &&
    c.BLIZZARD_CLIENT_SECRET &&
    /^[a-f0-9]{64}$/.test(c.BNET_TOKEN_KEY || "")
  );
}
export function telegramConfigured(env) {
  const c = backendConfig(env, "telegram");
  return (
    c.TELEGRAM_ENABLED === "true" &&
    /^\d+:[A-Za-z0-9_-]{20,}$/.test(c.TELEGRAM_BOT_TOKEN || "") &&
    /^-\d+$/.test(c.TELEGRAM_CHAT_ID || "") &&
    ["group", "supergroup", "channel"].includes(c.TELEGRAM_CHAT_TYPE)
  );
}
export function telegramAppURL(env) {
  const c = backendConfig(env, "telegram");
  const value = c.TEST_APP_URL || c.APP_URL || (c.GUILDBASE_ENV === "test" ? null : DEFAULT_APP_URL);
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.pathname !== "/app/" ||
      url.search ||
      url.hash ||
      url.username ||
      url.password ||
      (c.GUILDBASE_ENV === "test" && url.origin === new URL(DEFAULT_APP_URL).origin)
    )
      return null;
    return url.href;
  } catch (_) {
    return null;
  }
}
// Node entry points retain their historical GUILDBASE_* aliases and defaults.
export function localConfig(source) {
  if (!source.GUILDBASE_ORGANIZER_KEY || source.GUILDBASE_ORGANIZER_KEY.length < 32)
    throw configurationError("GUILDBASE_ORGANIZER_KEY");
  return backendConfig({
    ORGANIZER_KEY: source.GUILDBASE_ORGANIZER_KEY,
    ...Object.fromEntries(
      [
        "BLIZZARD_CLIENT_ID",
        "BLIZZARD_CLIENT_SECRET",
        "BNET_TOKEN_KEY",
        "TELEGRAM_ENABLED",
        "TELEGRAM_BOT_TOKEN",
        "TELEGRAM_CHAT_ID",
        "TELEGRAM_CHAT_TYPE",
      ].map((key) => [key, source[key]]),
    ),
    ALLOWED_ORIGINS: source.GUILDBASE_ALLOWED_ORIGINS || "http://127.0.0.1:8080,http://localhost:8080",
    ROSTER_URL: source.GUILDBASE_ROSTER_URL || "http://127.0.0.1:8080/data/site.json",
    CATALOG_URL: source.GUILDBASE_CATALOG_URL || "http://127.0.0.1:8080/data/dungeons.json",
  });
}
export function adminConfig(source) {
  if (!source.GUILDBASE_API_URL || !source.GUILDBASE_ORGANIZER_KEY)
    throw configurationError("GUILDBASE_API_URL / GUILDBASE_ORGANIZER_KEY");
  let base;
  try {
    base = new URL(source.GUILDBASE_API_URL);
  } catch (_) {
    throw configurationError("GUILDBASE_API_URL");
  }
  if (base.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(base.hostname))
    throw configurationError("GUILDBASE_API_URL (HTTPS)");
  return Object.freeze({ base, key: source.GUILDBASE_ORGANIZER_KEY });
}
