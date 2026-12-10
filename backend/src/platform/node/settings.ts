import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_MIGRATIONS_DIR } from "./migrations.ts";
import { CONFIG_BINDINGS } from "../../shared/config.ts";

export interface NodeSettings {
  readonly host: string;
  readonly port: number;
  readonly dataDir: string;
  readonly databaseFile: string;
  readonly assetsDir: string;
  readonly migrationsDir: string;
  readonly bindings: Record<string, unknown>;
  readonly generatedSecrets: readonly string[];
  readonly missingSecrets: readonly string[];
}

type Environment = Readonly<Record<string, string | undefined>>;

const DEFAULTS: Readonly<Record<string, string>> = {
  ALLOWED_ORIGINS: "http://127.0.0.1:8080,http://localhost:8080",
  ROSTER_URL: "http://127.0.0.1:8080/data/site.json",
  CATALOG_URL: "http://127.0.0.1:8080/data/dungeons.json",
};

const ALIASES: Readonly<Record<string, string>> = {
  ALLOWED_ORIGINS: "GUILDBASE_ALLOWED_ORIGINS",
  ROSTER_URL: "GUILDBASE_ROSTER_URL",
  CATALOG_URL: "GUILDBASE_CATALOG_URL",
  ORGANIZER_KEY: "GUILDBASE_ORGANIZER_KEY",
};

const JSON_BINDINGS = new Set(["TEST_ROSTER", "TEST_CATALOG"]);
const SECRET = /(KEY|SECRET|TOKEN)$/;

function parsePort(value: string | undefined): number {
  const port = value === undefined || value === "" ? 8787 : Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT must be 0-65535, got "${value}".`);
  return port;
}

const DEV_SECRETS_FILE = "dev-secrets.json";
const TOKEN_KEY = /^[a-f0-9]{64}$/;

const REQUIRED_SECRETS: readonly {
  readonly enabled: (bindings: Record<string, unknown>) => boolean;
  readonly names: readonly string[];
}[] = [
  { enabled: (bindings) => Boolean(bindings.BLIZZARD_CLIENT_ID), names: ["BLIZZARD_CLIENT_SECRET", "BNET_TOKEN_KEY"] },
  { enabled: (bindings) => bindings.TELEGRAM_ENABLED === "true", names: ["TELEGRAM_BOT_TOKEN"] },
  { enabled: (bindings) => bindings.ORGANIZERS_ENABLED === "true", names: ["ORGANIZER_KEY"] },
];

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readDevSecrets(file: string): Record<string, unknown> {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const stored = parseObject(text);
  const key = stored?.BNET_TOKEN_KEY;
  if (!stored || (key !== undefined && !(typeof key === "string" && TOKEN_KEY.test(key))))
    throw new Error(`${file} is corrupt. Repair it or delete it to generate new development secrets.`);
  return stored;
}

function ensureDevTokenKey(bindings: Record<string, unknown>, dataDir: string): string[] {
  if (!bindings.BLIZZARD_CLIENT_ID || bindings.BNET_TOKEN_KEY) return [];
  const file = path.join(dataDir, DEV_SECRETS_FILE);
  const stored = readDevSecrets(file);
  const generated = stored.BNET_TOKEN_KEY === undefined;
  if (generated) {
    stored.BNET_TOKEN_KEY = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(stored, null, 2) + "\n", { mode: 0o600 });
    fs.chmodSync(file, 0o600);
  }
  bindings.BNET_TOKEN_KEY = stored.BNET_TOKEN_KEY;
  return generated ? ["BNET_TOKEN_KEY"] : [];
}

function findMissingSecrets(bindings: Record<string, unknown>): string[] {
  return REQUIRED_SECRETS.filter(({ enabled }) => enabled(bindings))
    .flatMap(({ names }) => names)
    .filter((name) => !bindings[name] || (name === "BNET_TOKEN_KEY" && !TOKEN_KEY.test(String(bindings[name]))))
    .map((name) => (bindings[name] ? `${name} (must be 64 hexadecimal characters)` : name));
}

function assertRequiredSecrets(bindings: Record<string, unknown>): void {
  const problems = findMissingSecrets(bindings);
  if (problems.length)
    throw new Error(
      `Missing required secrets: ${problems.join(", ")}. Provide them through the environment; see .env.example.`,
    );
}

export type SecretsMode = "require" | "generate" | "ignore";

export function readNodeSettings(
  env: Environment = process.env,
  cwd: string = process.cwd(),
  secrets: SecretsMode = "require",
): NodeSettings {
  const dataDir = path.resolve(cwd, env.DATA_DIR || "state/shared");
  const bindings: Record<string, unknown> = {};
  for (const name of CONFIG_BINDINGS) {
    const alias = ALIASES[name];
    const raw = env[name] || (alias ? env[alias] : undefined) || DEFAULTS[name];
    if (raw === undefined || raw === "") continue;
    bindings[name] = JSON_BINDINGS.has(name) ? JSON.parse(raw) : raw;
  }
  const organizerKey = bindings.ORGANIZER_KEY;
  if (typeof organizerKey === "string" && organizerKey.length < 32)
    throw new Error("ORGANIZER_KEY must be a private random value of at least 32 characters.");
  const generatedSecrets = secrets === "generate" ? ensureDevTokenKey(bindings, dataDir) : [];
  if (secrets === "require") assertRequiredSecrets(bindings);
  return {
    host: env.HOST || "127.0.0.1",
    port: parsePort(env.PORT),
    dataDir,
    databaseFile: path.join(dataDir, "shared.sqlite"),
    assetsDir: path.resolve(cwd, env.ASSETS_DIR || "dist"),
    migrationsDir: path.resolve(cwd, env.MIGRATIONS_DIR || DEFAULT_MIGRATIONS_DIR),
    bindings,
    generatedSecrets,
    missingSecrets: secrets === "generate" ? findMissingSecrets(bindings) : [],
  };
}

export function describeSettings(settings: NodeSettings): string[] {
  const lines = [
    `listen: http://${settings.host}:${settings.port}`,
    `database: ${settings.databaseFile}`,
    `assets: ${settings.assetsDir}`,
    `migrations: ${settings.migrationsDir}`,
  ];
  for (const name of CONFIG_BINDINGS) {
    const value = settings.bindings[name];
    if (value === undefined) lines.push(`${name}: (unset)`);
    else if (SECRET.test(name)) lines.push(`${name}: ***`);
    else lines.push(`${name}: ${typeof value === "string" ? value : "(json)"}`);
  }
  for (const name of settings.generatedSecrets) lines.push(`${name}: generated and stored in ${settings.dataDir}`);
  if (settings.missingSecrets.length)
    lines.push(
      `warning: enabled features are missing secrets (${settings.missingSecrets.join(", ")}); they will not work until these are set, see .env.example`,
    );
  if (settings.bindings.COLLECTION_ENABLED === "true" && !settings.bindings.GITHUB_COLLECTION_TOKEN)
    lines.push("warning: GITHUB_COLLECTION_TOKEN unset; published results are served but runs cannot be started");
  return lines;
}
