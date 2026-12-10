import type { SqlDatabase } from "./src/shared/application/sql.ts";

export function localDB(filename?: string, options?: { clock?: () => number }): SqlDatabase & { close(): void };
