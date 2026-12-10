import assert from "node:assert/strict";
import { test } from "node:test";
import { loadQueryCountGolden, loadQueryScenarios, queryCountNames } from "./testing/golden/golden.ts";
import { runQueryScenarios, type Handle } from "./testing/golden/query-scenarios.ts";
import { handle } from "./testing/legacy/worker.ts";

const OWNERS = ["accounts", "auction", "booking", "collection", "publication", "rejected", "telegram"];

const ROUTES = [
  "/agenda",
  "/me",
  "/proposals/:id",
  "/maintenance",
  "/organizer",
  "/propose",
  "/reserve",
  "/leave",
  "/cancel",
  "/change-dungeon",
  "/edit-proposal",
  "/enrollment",
  "/suggested-time",
  "/completion",
  "/admin/correct",
  "/admin/roster",
  "/admin/participants",
  "/auth/status",
  "/auth/login",
  "/auth/entry",
  "/auth/battlenet/callback",
  "/auth/logout",
  "/account/session",
  "/account/me",
  "/account/admin/accounts",
  "/account/logout-all",
  "/account/preferences",
  "/account/bootstrap-organizer",
  "/account/link-legacy",
  "/account/admin/roles",
  "/account/admin/revoke-sessions",
  "/auction/search",
  "/auction/quotes",
  "/auction/favorites",
  "/auction/history",
  "/auction/icon",
  "/auction/watches",
  "/collection/refresh",
  "/collection/status",
  "/collection/pipeline/claim",
  "/collection/pipeline/finish",
  "/app/service.json",
  "/app/data/site.json",
  "/app/data/dashboard.json",
  "/app/data/players.json",
  "/app/data/dungeons.json",
  "/app/data/craftables.0123456789ab.json",
  "/app/data/reference/profession",
  "/app/index.html",
];

const names = queryCountNames();
const goldens = new Map(names.map((name) => [name, loadQueryCountGolden(name)]));
const steps = [...goldens.values()].flatMap((file) => Object.values(file.scenarios).flat());

test("every module owns a scenarios file and a golden file with the same scenarios", async () => {
  assert.deepEqual(
    OWNERS.filter((owner) => !names.includes(owner)),
    [],
  );
  for (const name of names) {
    const scenarios = await loadQueryScenarios(name);
    assert.deepEqual(Object.keys(goldens.get(name)?.scenarios ?? {}), Object.keys(scenarios), name);
  }
});

test("the frozen baselines are internally consistent and exercise real work", () => {
  assert.ok(steps.every((step) => step.count === step.statements.length));
  assert.ok(steps.some((step) => step.count > 10));
  assert.ok(steps.length > 200);
});

test("the frozen baselines cover every route a Phase 2 module owns", () => {
  const recorded = steps.map((step) => step.name);
  assert.deepEqual(
    ROUTES.filter((route) => !recorded.some((name) => name.includes(route))),
    [],
  );
});

for (const name of names)
  test(`${name}: the new pipeline issues exactly the frozen D1 statements, in order, for every scenario`, async () => {
    const actual = await runQueryScenarios(handle as Handle, await loadQueryScenarios(name));
    for (const [scenario, expected] of Object.entries(goldens.get(name)?.scenarios ?? {})) {
      assert.deepEqual(
        actual[scenario]?.map(({ name: step, status, count }) => ({ name: step, status, count })),
        expected.map(({ name: step, status, count }) => ({ name: step, status, count })),
        scenario,
      );
      for (const [index, step] of expected.entries())
        assert.deepEqual(actual[scenario]?.[index]?.statements, step.statements, `${scenario}: ${step.name}`);
    }
  });
