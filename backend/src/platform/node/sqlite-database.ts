import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import type { SqlDatabase, SqlResult, SqlRow, SqlStatement, SqlValue } from "../../shared/application/sql.ts";
import { applyMigrations, type MigrationOptions } from "./migrations.ts";

export const D1_MAX_BOUND_PARAMETERS = 100;
export const D1_MAX_STATEMENT_BYTES = 100_000;

const TRANSACTION_CONTROL =
  /^\s*(?:(?:--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)\s*)*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i;
const WRITES = /^\s*(?:(?:--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)\s*)*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;

export interface NodeSqliteOptions {
  readonly clock?: () => number;
  readonly migrations?: MigrationOptions | false;
}

export interface NodeSqliteDatabase extends SqlDatabase {
  readonly raw: DatabaseSync;
  close(): void;
}

interface BoundStatement extends SqlStatement {
  readonly sql: string;
  readonly values: readonly SQLInputValue[];
}

function describeType(value: unknown): string {
  return value === null ? "null" : typeof value;
}

function toBindable(value: unknown): SQLInputValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "bigint")
    return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new TypeError(`D1_TYPE_ERROR: Type '${describeType(value)}' not supported for value '${String(value)}'`);
}

function assertStatementAllowed(sql: string): void {
  if (Buffer.byteLength(sql, "utf8") > D1_MAX_STATEMENT_BYTES)
    throw new Error(`D1_ERROR: statement too long: ${D1_MAX_STATEMENT_BYTES} byte limit exceeded`);
  if (TRANSACTION_CONTROL.test(sql))
    throw new Error("D1_ERROR: transaction control statements are not allowed; use batch() for atomic writes");
}

const plain = <Row>(row: unknown): Row => ({ ...(row as object) }) as Row;

function execute(db: DatabaseSync, sql: string, values: readonly SQLInputValue[]): SqlResult<SqlRow> {
  const statement: StatementSync = db.prepare(sql);
  if (statement.columns().length === 0) {
    const result = statement.run(...values);
    return {
      success: true,
      results: [],
      meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
    };
  }
  const results = statement.all(...values).map((row) => plain<SqlRow>(row));
  const changes = WRITES.test(sql)
    ? Number((db.prepare("SELECT changes() AS n").get() as { n: number | bigint }).n)
    : 0;
  return { success: true, results, meta: { changes } };
}

function createStatement(db: DatabaseSync, sql: string, values: readonly SQLInputValue[]): BoundStatement {
  return {
    sql,
    values,
    bind(...args: SqlValue[]) {
      if (args.length > D1_MAX_BOUND_PARAMETERS)
        throw new Error(`D1_ERROR: too many SQL variables: ${args.length} bound, limit ${D1_MAX_BOUND_PARAMETERS}`);
      return createStatement(db, sql, args.map(toBindable));
    },
    async first<Row = SqlRow>() {
      const row = db.prepare(sql).get(...values);
      return row === undefined ? null : plain<Row>(row);
    },
    async all<Row = SqlRow>() {
      return execute(db, sql, values) as SqlResult<Row>;
    },
    async run() {
      return execute(db, sql, values) as SqlResult;
    },
  };
}

function installFixtureClock(db: DatabaseSync, clock: () => number): void {
  db.function("strftime", (format, value) => {
    if (value !== "now" || !["%s", "%f"].includes(String(format))) throw Error("Unsupported fixture clock format");
    return format === "%s" ? String(Math.floor(clock() / 1000)) : "00." + String(clock() % 1000).padStart(3, "0");
  });
}

export function createNodeSqliteDatabase(filename = ":memory:", options: NodeSqliteOptions = {}): NodeSqliteDatabase {
  const db = new DatabaseSync(filename);
  try {
    db.exec("PRAGMA foreign_keys=ON");
    if (options.clock) installFixtureClock(db, options.clock);
    if (options.migrations !== false) applyMigrations(db, options.migrations ?? {});
  } catch (error) {
    db.close();
    throw error;
  }
  return {
    raw: db,
    prepare(sql) {
      assertStatementAllowed(sql);
      return createStatement(db, sql, []);
    },
    async batch<Row = SqlRow>(statements: SqlStatement[]) {
      const bound = statements.map((statement) => {
        const candidate = statement as Partial<BoundStatement>;
        if (typeof candidate.sql !== "string" || !Array.isArray(candidate.values))
          throw new TypeError("D1_ERROR: batch() accepts only statements prepared by this database");
        return candidate as BoundStatement;
      });
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = bound.map((statement) => execute(db, statement.sql, statement.values) as SqlResult<Row>);
        db.exec("COMMIT");
        return results;
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },
    close() {
      db.close();
    },
  };
}
