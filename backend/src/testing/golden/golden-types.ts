import type { SqlValue } from "../../shared/application/sql.ts";

export interface GoldenStatement {
  readonly sql: string;
  readonly values: SqlValue[];
}

export type TelegramState = "disabled" | "pending";

export interface GoldenCommand {
  readonly name: string;
  readonly telegram: TelegramState;
  readonly actorId: string;
  readonly path: string;
  readonly now: string;
  readonly requestBody: Record<string, unknown>;
  readonly resolvedBody: Record<string, unknown>;
  readonly bodyHash: string;
  readonly statements: GoldenStatement[];
}

export interface GoldenFile {
  readonly generatedBy: string;
  readonly commands: GoldenCommand[];
}

export interface QueryCountStep {
  readonly name: string;
  readonly status: number;
  readonly count: number;
  readonly statements: { readonly via: string; readonly sql: string }[];
}

export interface QueryCountFile {
  readonly generatedBy: string;
  readonly scenarios: Readonly<Record<string, QueryCountStep[]>>;
}
