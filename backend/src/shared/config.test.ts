import assert from "node:assert/strict";
import { test } from "node:test";
import { CONFIG_BINDINGS, parseConfig } from "./config.ts";

test("every binding is optional", () => {
  assert.deepEqual(
    Object.values(parseConfig({})).filter((value) => value !== undefined),
    [],
  );
});

test("unknown bindings such as DB and ASSETS are ignored", () => {
  const config = parseConfig({ DB: {}, ASSETS: {}, ROSTER_URL: "https://x.test/site.json" });
  assert.equal(config.ROSTER_URL, "https://x.test/site.json");
  assert.equal("DB" in config, false);
});

test("wrongly typed values fall back to undefined instead of failing the request", () => {
  assert.equal(parseConfig({ ALLOWED_ORIGINS: 42, TELEGRAM_ENABLED: { nope: true } }).ALLOWED_ORIGINS, undefined);
});

test("test fixtures pass through untouched", () => {
  const roster = { members: [{ id: "a" }] };
  assert.equal(parseConfig({ TEST_ROSTER: roster }).TEST_ROSTER, roster);
});

test("each call parses its own bindings", () => {
  assert.equal(parseConfig({ APP_URL: "https://one.test" }).APP_URL, "https://one.test");
  assert.equal(parseConfig({ APP_URL: "https://two.test" }).APP_URL, "https://two.test");
});

test("the binding list names the documented variables", () => {
  for (const name of [
    "ALLOWED_ORIGINS",
    "BNET_TOKEN_KEY",
    "TELEGRAM_BOT_TOKEN",
    "PUBLIC_ORIGIN",
    "TRUSTED_CLIENT_IP_HEADER",
  ])
    assert.ok(CONFIG_BINDINGS.includes(name as never), name);
});
