import { createNodeSqliteDatabase, type NodeSqliteDatabase } from "../platform/node/sqlite-database.ts";

export function createTestDatabase(options: { clock?: () => number } = {}): NodeSqliteDatabase {
  return createNodeSqliteDatabase(":memory:", options);
}
