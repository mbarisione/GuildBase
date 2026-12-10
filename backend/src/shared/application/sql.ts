export type SqlValue = string | number | bigint | null | Uint8Array | ArrayBuffer;

export interface SqlMeta {
  readonly changes: number;
  readonly last_row_id?: number;
}

export interface SqlResult<Row = never> {
  readonly success?: boolean;
  readonly results: Row[];
  readonly meta: SqlMeta;
}

export type SqlRow = Record<string, unknown>;

export interface SqlStatement {
  bind(...values: SqlValue[]): SqlStatement;
  first<Row = SqlRow>(): Promise<Row | null>;
  all<Row = SqlRow>(): Promise<SqlResult<Row>>;
  run(): Promise<SqlResult>;
}

export interface SqlDatabase {
  prepare(sql: string): SqlStatement;
  batch<Row = SqlRow>(statements: SqlStatement[]): Promise<SqlResult<Row>[]>;
}
