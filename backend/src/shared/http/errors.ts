import { errorMessage, errorStatus } from "../domain/app-error.ts";
import { GENERIC_UNAVAILABLE } from "../domain/messages.ts";
import { json } from "./json.ts";

export function mainErrorResponse(error: unknown, cors: Readonly<Record<string, string>> = {}): Response {
  const status = errorStatus(error);
  return json({ error: status ? errorMessage(error) : GENERIC_UNAVAILABLE }, status ?? 503, { ...cors });
}
