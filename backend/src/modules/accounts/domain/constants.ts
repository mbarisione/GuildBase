import { DAY_MS } from "../../../shared/domain/constants.ts";

export const ISSUER = "https://oauth.battle.net";
export const PROFILE_ENDPOINT =
  "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US";
export const PROFILE_ORIGIN = "https://eu.api.blizzard.com";
export const PROFILE_NAMESPACE = "profile-forever-eu";
export const DEFAULT_ROSTER_URL = "https://mbarisione.github.io/GuildBase/data/site.json";

export const SESSION_COOKIE = "__Host-guildbase-session";
export const OAUTH_FLOW_COOKIE = "__Host-guildbase-oauth";

export const SESSION_LIFETIME_MS = 30 * DAY_MS;
export const SESSION_COOKIE_MAX_AGE = 30 * 86400;
export const OAUTH_FLOW_MAX_AGE = 300;
export const OAUTH_TRANSACTION_MS = 300_000;
export const LOGIN_WINDOW_MS = 600_000;
export const LOGIN_ATTEMPT_LIMIT = 20;
export const OWNERSHIP_PROOF_MS = DAY_MS;
export const OWNERSHIP_RETRY_MS = 300_000;
export const OWNERSHIP_REFRESH_MS = 3_600_000;
export const ROSTER_MAX_AGE_MS = 30 * DAY_MS;
export const TOKEN_CAP_SECONDS = 30 * 86400;
export const TOKEN_RETENTION_MS = 30 * DAY_MS;
export const PROOF_RETENTION_MS = 30 * DAY_MS;
export const BOOTSTRAP_WINDOW_MS = 900_000;
export const DEFAULT_TOKEN_LIFETIME_SECONDS = 300;
export const MAX_PREFERENCE_IDS = 30;
export const MAX_REQUEST_CHARS = 8192;
export const MAX_AUTH_CODE_CHARS = 4096;
export const MAX_INVITE_CHARS = 512;
export const VALID_OWNERSHIP_OUTCOMES: readonly string[] = ["ok", "empty", "partial"];
