import type { SqlDatabase, SqlStatement, SqlValue } from "../shared/application/sql.ts";

export interface RecordedQuery {
  readonly sql: string;
  readonly values: readonly SqlValue[];
  readonly via: "first" | "all" | "run" | "batch";
}

interface RecordingStatement extends SqlStatement {
  readonly sql: string;
  readonly values: SqlValue[];
}

export interface RecordingDatabase extends SqlDatabase {
  readonly queries: RecordedQuery[];
  readonly batches: RecordedQuery[][];
}

export function recordingDatabase(inner: SqlDatabase): RecordingDatabase {
  const queries: RecordedQuery[] = [];
  const batches: RecordedQuery[][] = [];
  const real = (sql: string, values: SqlValue[]) => inner.prepare(sql).bind(...values);
  const statement = (sql: string, values: SqlValue[]): RecordingStatement => ({
    sql,
    values,
    bind: (...args) => {
      // D1 validates bound values inside bind(), not when the statement runs; the inner adapter mirrors that.
      inner.prepare(sql).bind(...args);
      return statement(sql, args);
    },
    first: (...rest) => {
      queries.push({ sql, values, via: "first" });
      return real(sql, values).first(...rest);
    },
    all: () => {
      queries.push({ sql, values, via: "all" });
      return real(sql, values).all();
    },
    run: () => {
      queries.push({ sql, values, via: "run" });
      return real(sql, values).run();
    },
  });
  return {
    queries,
    batches,
    prepare: (sql) => statement(sql, []),
    batch: (statements) => {
      const recorded = statements as RecordingStatement[];
      const group = recorded.map(({ sql, values }): RecordedQuery => ({ sql, values: [...values], via: "batch" }));
      queries.push(...group);
      batches.push(group);
      return inner.batch(recorded.map(({ sql, values }) => real(sql, values)));
    },
  };
}
