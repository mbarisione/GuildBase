// D1-compatible local/test adapter. Hosted code uses the actual D1 binding.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
export function localDB(filename = ":memory:", { clock } = {}) {
  const db = new DatabaseSync(filename);
  db.exec("PRAGMA foreign_keys=ON");
  // Tests can advance SQLite's clock at execution boundaries without sleeps or
  // changing production SQL. Real local servers retain SQLite's normal clock.
  if (clock)
    db.function("strftime", (format, value) => {
      if (value === "now" && format === "%Y-%m-%dT%H:%M:%fZ") return new Date(clock()).toISOString();
      if (value !== "now" || !["%s", "%f"].includes(format)) throw Error("Unsupported fixture clock format");
      return format === "%s" ? String(Math.floor(clock() / 1000)) : "00." + String(clock() % 1000).padStart(3, "0");
    });
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='participants'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0001_shared.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='accounts'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0002_accounts.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='auction_favorites'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0003_auction.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='completion_overrides'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0004_completion_overrides.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='proposal_instances'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0005_telegram.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='telegram_message_binding'").get()) {
    try {
      db.exec(fs.readFileSync(new URL("./migrations/0006_telegram_message_bindings.sql", import.meta.url), "utf8"));
    } catch (error) {
      db.close();
      throw new Error(
        "Telegram binding migration failed; run telegram_admin.py check-bindings and review conflicts. No bindings were reassigned.",
        { cause: error },
      );
    }
  }
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='day_proposals'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0007_day_proposals.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='auction_history_points'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0008_auction_history.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='auction_watches'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0008_auction_watches.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='collector_metadata'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0007_game_data.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='telegram_vacancies'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0009_telegram_vacancies.sql", import.meta.url), "utf8"));
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='collection_job'").get())
    db.exec(fs.readFileSync(new URL("./migrations/0010_collection.sql", import.meta.url), "utf8"));
  function prepare(sql, values = []) {
    return {
      sql,
      values,
      bind(...args) {
        return prepare(sql, args);
      },
      async first() {
        return db.prepare(sql).get(...values) || null;
      },
      async all() {
        return { results: db.prepare(sql).all(...values) };
      },
      async run() {
        const result = db.prepare(sql).run(...values);
        return { meta: { changes: Number(result.changes) } };
      },
    };
  }
  return {
    prepare,
    async batch(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        // Mirror D1: read-like and RETURNING statements surface rows in batch results.
        const results = statements.map((s) => {
          const stmt = db.prepare(s.sql);
          if (/^\s*(SELECT|WITH|VALUES)\b/i.test(s.sql))
            return { results: stmt.all(...s.values), meta: { changes: 0 } };
          if (/\bRETURNING\b/i.test(s.sql)) {
            const rows = stmt.all(...s.values);
            return { results: rows, meta: { changes: rows.length } };
          }
          return { results: [], meta: { changes: Number(stmt.run(...s.values).changes) } };
        });
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close() {
      db.close();
    },
  };
}
