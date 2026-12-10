import assert from "node:assert/strict";
import { test } from "node:test";
import { createFakeBackground } from "../../testing/fakes.ts";
import { createNodeSqliteDatabase } from "../node/sqlite-database.ts";
import { coreFromBindings, createWorkerHandlers } from "./handlers.ts";

test("the D1 binding and ASSETS are used directly, config is rebuilt per call", () => {
  const db = createNodeSqliteDatabase();
  const assets = { fetch: async () => new Response("a") };
  const ctx = createFakeBackground();
  const first = coreFromBindings({ DB: db, ASSETS: assets, APP_URL: "https://one.test" }, ctx);
  const second = coreFromBindings({ DB: db, APP_URL: "https://two.test" }, ctx);
  assert.equal(first.db, db);
  assert.equal(first.assets, assets);
  assert.equal(first.background, ctx);
  assert.equal(first.config.APP_URL, "https://one.test");
  assert.equal(second.config.APP_URL, "https://two.test");
  assert.equal(second.assets, undefined);
  db.close();
});

test("fetch answers through the full pipeline", async () => {
  const handlers = createWorkerHandlers(coreFromBindings);
  const response = await handlers.fetch(new Request("https://api.test/agenda"), {}, createFakeBackground());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "Servizio condiviso non configurato." });
});

test("scheduled hands the whole job to waitUntil and swallows failures", async () => {
  const handlers = createWorkerHandlers(() => {
    throw new Error("bindings broken");
  });
  const ctx = createFakeBackground();
  handlers.scheduled({ cron: "* * * * *" }, {}, ctx);
  assert.equal(ctx.tasks.length, 1);
  await assert.doesNotReject(Promise.all(ctx.tasks));
});

test("scheduled cleanup runs against the database", async () => {
  const db = createNodeSqliteDatabase();
  const handlers = createWorkerHandlers(coreFromBindings);
  const ctx = createFakeBackground();
  handlers.scheduled({ cron: "31 */3 * * *" }, { DB: db }, ctx);
  await Promise.all(ctx.tasks);
  db.close();
});
