import type { SqlValue } from "../shared/application/sql.ts";

const UUID_V4 = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g;
const TIMESTAMP = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z/g;

export interface NormalizeOptions {
  readonly keep?: ReadonlySet<string>;
  readonly timestamps?: boolean;
}

export function normalizeText(text: string, { keep, timestamps = false }: NormalizeOptions = {}): string {
  const identified = text.replace(UUID_V4, (match) => (keep?.has(match) ? match : "<uuid>"));
  return timestamps ? identified.replace(TIMESTAMP, "<timestamp>") : identified;
}

export const normalizeValue = (value: SqlValue, options?: NormalizeOptions): SqlValue =>
  typeof value === "string" ? normalizeText(value, options) : value;
