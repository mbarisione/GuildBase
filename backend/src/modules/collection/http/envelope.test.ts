import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError } from "../../../shared/domain/app-error.ts";
import { collectionErrorResponse, collectionJson } from "./envelope.ts";

test("collectionJson only adds Cache-Control", () => {
  const response = collectionJson({ ok: true });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), null);
});

test("the collection envelope falls back to its own unavailable text", async () => {
  assert.deepEqual(await collectionErrorResponse(new Error("x")).json(), {
    error: "Aggiornamento non disponibile. Ultimi dati conservati.",
  });
  const known = collectionErrorResponse(new AppError(404, "Non trovato"));
  assert.equal(known.status, 404);
  assert.deepEqual(await known.json(), { error: "Non trovato" });
});
