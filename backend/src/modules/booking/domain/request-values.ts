export type RequestSqlValue = string | number | bigint | null | Uint8Array | ArrayBuffer;

// Request values must reach bind() unchanged, undefined included: D1 throws on it and that 503 is current behaviour.
export const uncheckedSqlValue = (value: unknown): RequestSqlValue => value as RequestSqlValue;

export const uncheckedString = (value: unknown): string => value as string;

export const textOrUndefined = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
