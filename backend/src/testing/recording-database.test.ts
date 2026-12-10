import assert from "node:assert/strict";
import { test } from "node:test";
import type { SqlValue } from "../shared/application/sql.ts";
import { recordingDatabase } from "./recording-database.ts";
import { createTestDatabase } from "./test-database.ts";

test("bind throws at bind time for unsupported values, like D1", () => {
  const inner = createTestDatabase();
  const recording = recordingDatabase(inner);
  const statement = recording.prepare("SELECT ? AS v");
  assert.throws(() => statement.bind(undefined as unknown as SqlValue), /D1_TYPE_ERROR: Type 'undefined'/);
  assert.throws(() => statement.bind({} as unknown as SqlValue), /D1_TYPE_ERROR: Type 'object'/);
  assert.deepEqual(recording.queries, []);
  inner.close();
});

test("bind keeps recording lazily and returns a reusable statement for supported values", async () => {
  const inner = createTestDatabase();
  const recording = recordingDatabase(inner);
  const statement = recording.prepare("SELECT ? AS v").bind(null);
  assert.deepEqual(recording.queries, []);
  assert.deepEqual(await statement.first(), { v: null });
  assert.deepEqual(await recording.prepare("SELECT ? AS v").bind("x").first(), { v: "x" });
  assert.deepEqual(
    recording.queries.map(({ sql, values, via }) => ({ sql, values, via })),
    [
      { sql: "SELECT ? AS v", values: [null], via: "first" },
      { sql: "SELECT ? AS v", values: ["x"], via: "first" },
    ],
  );
  inner.close();
});
