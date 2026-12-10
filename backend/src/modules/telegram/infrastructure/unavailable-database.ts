import type { SqlDatabase } from "../../../shared/application/sql.ts";

const unavailable = (): never => {
  throw new TypeError("Cannot read properties of undefined (reading 'prepare')");
};

export const unavailableDatabase: SqlDatabase = { prepare: unavailable, batch: unavailable };
