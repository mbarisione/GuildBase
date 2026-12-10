import type { AppError } from "../domain/app-error.ts";

export interface JsonBodyPolicy {
  readonly maxChars: number;
  readonly tooLarge: AppError;
  readonly invalid: AppError;
}

export async function readLimitedText(request: Request, maxChars: number, tooLarge: AppError): Promise<string> {
  const raw = await request.text();
  if (raw.length > maxChars) throw tooLarge;
  return raw;
}

export function parseJsonObject(raw: string, invalid: AppError): Record<string, unknown> {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid;
  return body as Record<string, unknown>;
}

export async function readJsonObject(request: Request, policy: JsonBodyPolicy): Promise<Record<string, unknown>> {
  return parseJsonObject(await readLimitedText(request, policy.maxChars, policy.tooLarge), policy.invalid);
}
