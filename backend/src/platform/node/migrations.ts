import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";

export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL("../../../migrations/", import.meta.url));

export const BINDING_MIGRATION_ERROR =
  "Telegram binding migration failed; run telegram_admin.py check-bindings and review conflicts. No bindings were reassigned.";

const LEGACY_ORDER = [
  ["0001_shared", "participants"],
  ["0002_accounts", "accounts"],
  ["0003_auction", "auction_favorites"],
  ["0004_completion_overrides", "completion_overrides"],
  ["0005_telegram", "proposal_instances"],
  ["0006_telegram_message_bindings", "telegram_message_binding"],
  ["0007_day_proposals", "day_proposals"],
  ["0008_auction_history", "auction_history_points"],
  ["0008_auction_watches", "auction_watches"],
  ["0007_game_data", "collector_metadata"],
  ["0009_telegram_vacancies", "telegram_vacancies"],
  ["0010_collection", "collection_job"],
] as const;

export interface MigrationOptions {
  readonly dir?: string;
}

export interface MigrationFile {
  readonly name: string;
  readonly path: string;
}

const BINDING_MIGRATION = "0006_telegram_message_bindings";

export function listMigrations(dir: string = DEFAULT_MIGRATIONS_DIR): MigrationFile[] {
  const files = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .map((file) => ({ name: file.slice(0, -4), path: path.join(dir, file) }));
  const rank = (name: string) => {
    const index = LEGACY_ORDER.findIndex(([legacy]) => legacy === name);
    return index === -1 ? LEGACY_ORDER.length : index;
  };
  return files.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

const exists = (db: DatabaseSync, name: string): boolean =>
  !!db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(name);

function adoptLegacyDatabase(db: DatabaseSync): void {
  const record = db.prepare("INSERT OR IGNORE INTO schema_migrations(name,applied_at) VALUES (?,?)");
  const now = new Date().toISOString();
  for (const [name, marker] of LEGACY_ORDER) if (exists(db, marker)) record.run(name, now);
}

export function applyMigrations(db: DatabaseSync, options: MigrationOptions = {}): string[] {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  const tracked = db.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get() as { n: number | bigint };
  if (Number(tracked.n) === 0) adoptLegacyDatabase(db);
  const applied = new Set(
    (db.prepare("SELECT name FROM schema_migrations").all() as { name: string }[]).map((row) => row.name),
  );
  const ran: string[] = [];
  for (const migration of listMigrations(options.dir)) {
    if (applied.has(migration.name)) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(fs.readFileSync(migration.path, "utf8"));
      db.prepare("INSERT INTO schema_migrations(name,applied_at) VALUES (?,?)").run(
        migration.name,
        new Date().toISOString(),
      );
      db.exec("COMMIT");
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      if (migration.name === BINDING_MIGRATION) throw new Error(BINDING_MIGRATION_ERROR, { cause: error });
      throw error;
    }
    ran.push(migration.name);
  }
  return ran;
}
