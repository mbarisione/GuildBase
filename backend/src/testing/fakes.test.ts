import assert from "node:assert/strict";
import { test } from "node:test";
import { createFakeBackground, createFakeHttp, createTestDeps, fixedJwks } from "./fakes.ts";

test("fake http routes by caller, records calls and rejects unexpected callers", async () => {
  const http = createFakeHttp({ game: async () => new Response("game") });
  assert.equal(await (await http.clients.game("https://g.test/x")).text(), "game");
  await assert.rejects(http.clients.telegram("https://t.test/y"), /Unexpected telegram request to https:\/\/t.test\/y/);
  assert.deepEqual(
    http.calls.map((call) => [call.caller, call.url]),
    [
      ["game", "https://g.test/x"],
      ["telegram", "https://t.test/y"],
    ],
  );
});

test("fake background keeps tasks until settled, including rejections", async () => {
  const background = createFakeBackground();
  background.waitUntil(Promise.resolve(1));
  background.waitUntil(Promise.reject(new Error("late")));
  await background.settled();
  assert.equal(background.tasks.length, 2);
});

test("fixedJwks returns the same keys for any kid", async () => {
  assert.deepEqual(await fixedJwks([{ kid: "a" }]).keys("a"), [{ kid: "a" }]);
});

test("createTestDeps wires config, fakes and the composed module APIs", () => {
  const { deps, http, core } = createTestDeps({ bindings: { APP_URL: "https://app.test" } });
  assert.equal(deps.config.APP_URL, "https://app.test");
  assert.equal(core.db, undefined);
  assert.equal(http.calls.length, 0);
  assert.deepEqual(Object.keys(deps.apis).sort(), [
    "accounts",
    "auction",
    "booking",
    "collection",
    "maintenance",
    "publication",
    "telegram",
  ]);
});
