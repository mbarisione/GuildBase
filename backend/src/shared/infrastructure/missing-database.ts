import type { SqlDatabase } from "../application/sql.ts";

const missing = (): never => {
  throw new TypeError("The DB binding is not configured");
};

export const missingDatabase: SqlDatabase = { prepare: missing, batch: missing };

export const rejectMissingDatabase = async (): Promise<never> => {
  throw new Error("DB binding is not configured");
};
