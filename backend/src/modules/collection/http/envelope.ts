import { errorMessage, errorStatus } from "../../../shared/domain/app-error.ts";
import { COLLECTION_UNAVAILABLE } from "../domain/messages.ts";

export function collectionJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function collectionErrorResponse(error: unknown): Response {
  const status = errorStatus(error);
  return collectionJson({ error: status ? errorMessage(error) : COLLECTION_UNAVAILABLE }, status ?? 503);
}
