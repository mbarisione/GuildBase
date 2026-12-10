import type { SqlValue } from "./sql.ts";

export type CommandBody = Record<string, unknown>;

export interface StatementCollector {
  add(sql: string, values?: SqlValue[]): void;
  guard(condition: string, values?: SqlValue[]): void;
  mutate(sql: string, values?: SqlValue[]): void;
}

export interface AtomicCommandSpec {
  readonly actorId: string;
  readonly path: string;
  readonly body: CommandBody;
  readonly now: Date;
  build(statements: StatementCollector): void | Promise<void>;
}

export type CommitResult =
  { readonly kind: "committed" } | { readonly kind: "replayed" } | { readonly kind: "conflict" };

export interface AtomicCommand {
  commit(spec: AtomicCommandSpec): Promise<CommitResult>;
}
