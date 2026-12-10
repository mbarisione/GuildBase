import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { applyMigrations } from "./migrations.ts";
import { readNodeSettings } from "./settings.ts";

const settings = readNodeSettings(process.env, process.cwd(), "ignore");
fs.mkdirSync(settings.dataDir, { recursive: true });
const database = new DatabaseSync(settings.databaseFile);
try {
  const applied = applyMigrations(database, { dir: settings.migrationsDir });
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
} finally {
  database.close();
}
