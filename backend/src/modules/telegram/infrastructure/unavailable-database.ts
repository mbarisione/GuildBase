import type { SqlDatabase } from "../../../shared/application/sql.ts";

const unavailable = (): never => {
  throw new TypeError("The DB binding is not configured");
};

export const unavailableDatabase: SqlDatabase = { prepare: unavailable, batch: unavailable };
