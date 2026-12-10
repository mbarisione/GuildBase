import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestDeps, fixedJwks } from "../../../testing/fakes.ts";
import { createCollectionDeps } from "./collection-deps.ts";
import { githubJwks } from "./github-jwks.ts";

test("production wiring uses the shared cached GitHub source", () => {
  const { core } = createTestDeps();
  assert.equal(createCollectionDeps(core).jwks, githubJwks);
  assert.equal(createCollectionDeps(core).jwks, createCollectionDeps(core).jwks);
});

test("an injected JWKS source replaces the cached one and is never wrapped", () => {
  const jwks = fixedJwks([]);
  const { core } = createTestDeps({ jwks });
  assert.equal(createCollectionDeps(core).jwks, jwks);
});

test("the collection client and background tasks come from the core", () => {
  const { core } = createTestDeps();
  const deps = createCollectionDeps(core);
  assert.equal(deps.http, core.http.collection);
  assert.equal(deps.background, core.background);
});

test("a missing DB fails when the repository is used, not when it is built", async () => {
  const { core } = createTestDeps();
  const { repository } = createCollectionDeps(core);
  await assert.rejects(async () => repository.current(), /DB binding/);
});
