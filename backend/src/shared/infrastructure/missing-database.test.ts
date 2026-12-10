import assert from "node:assert/strict";
import { test } from "node:test";
import { missingDatabase, rejectMissingDatabase } from "./missing-database.ts";

test("a missing database fails every use with a plain TypeError, never an HTTP status", () => {
  for (const use of [() => missingDatabase.prepare("SELECT 1"), () => missingDatabase.batch([])])
    assert.throws(use, (error: unknown) => error instanceof TypeError && !("status" in error));
});

test("the stub for a module that cannot start without a database rejects with a plain Error", async () => {
  await assert.rejects(rejectMissingDatabase(), (error: unknown) => {
    return error instanceof Error && error.constructor === Error && error.message === "DB binding is not configured";
  });
});
