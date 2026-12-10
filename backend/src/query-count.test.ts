import assert from "node:assert/strict";
import { test } from "node:test";
import { handle } from "./testing/legacy/worker.ts";
import { loadQueryCountGolden } from "./testing/golden/golden.ts";
import { runQueryScenarios, type Handle } from "./testing/golden/query-scenarios.ts";

const golden = loadQueryCountGolden();

test("the frozen baseline is internally consistent and exercises real work", () => {
  const steps = Object.values(golden.scenarios).flat();
  assert.ok(steps.every((step) => step.count === step.statements.length));
  assert.ok(steps.some((step) => step.count > 10));
  assert.deepEqual(Object.keys(golden.scenarios), ["booking", "rejected"]);
});

test("the new pipeline issues exactly the frozen D1 statements, in order, for every scenario", async () => {
  const actual = await runQueryScenarios(handle as Handle);
  for (const [scenario, expected] of Object.entries(golden.scenarios)) {
    assert.deepEqual(
      actual[scenario]?.map(({ name, status, count }) => ({ name, status, count })),
      expected.map(({ name, status, count }) => ({ name, status, count })),
      scenario,
    );
    for (const [index, step] of expected.entries())
      assert.deepEqual(actual[scenario]?.[index]?.statements, step.statements, `${scenario}: ${step.name}`);
  }
});
