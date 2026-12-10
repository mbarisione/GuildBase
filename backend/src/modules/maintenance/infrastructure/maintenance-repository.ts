import type { SqlDatabase } from "../../../shared/application/sql.ts";
import type { MaintenanceRepository } from "../application/cleanup.ts";

const EXPIRED_RECORDS = [
  "DELETE FROM groups WHERE starts_at < ?",
  "DELETE FROM completions WHERE confirmed_at < ?",
  "DELETE FROM commands WHERE created_at < ?",
  "DELETE FROM audit WHERE created_at < ?",
];

export function createMaintenanceRepository(db: SqlDatabase): MaintenanceRepository {
  return {
    async deleteExpired(cutoff) {
      await db.batch(EXPIRED_RECORDS.map((sql) => db.prepare(sql).bind(cutoff)));
    },
  };
}
