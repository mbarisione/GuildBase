import { test } from "node:test";
import assert from "node:assert/strict";
import {
  backendConfig,
  BACKEND_DEFAULTS,
  BACKEND_FIELDS,
  allowedOrigins,
  accountConfigured,
  telegramConfigured,
  telegramAppURL,
  localConfig,
  adminConfig,
  rosterURL,
} from "../backend/config.mjs";
import { localDB } from "../backend/local-db.mjs";
const worker = await import(process.env.GUILDBASE_WORKER_MODULE || "../backend/worker.mjs");

test("shared defaults, exact flags, scope isolation and binding identity preserve the deployment contract", () => {
  const DB = { prepare() {}, batch() {} },
    ASSETS = { fetch() {} };
  const raw = {
    DB,
    ASSETS,
    BLIZZARD_CLIENT_SECRET: "fixture-only-secret",
    TELEGRAM_BOT_TOKEN: "fixture-only-bot",
    TEST_ROSTER: { members: [] },
    TEST_COLLECTION_FETCH: async () => new Response(),
    ALLOWED_ORIGINS: " https://one.invalid ,https://two.invalid ",
    COLLECTION_ENABLED: true,
  };
  const c = backendConfig(raw);
  assert.equal(c.DB, DB);
  assert.equal(c.ASSETS, ASSETS);
  assert.ok(Object.isFrozen(c));
  assert.equal(c.COLLECTION_REF, "main");
  assert.equal(rosterURL(c), BACKEND_DEFAULTS.ROSTER_URL);
  assert.equal(c.ROSTER_URL, undefined);
  assert.equal(c.COLLECTION_ENABLED, "false");
  assert.equal(backendConfig({ ...raw, COLLECTION_ENABLED: "true" }).COLLECTION_ENABLED, "true");
  assert.deepEqual(allowedOrigins(raw), ["https://one.invalid", "https://two.invalid"]);
  const account = backendConfig(raw, "account");
  assert.equal(account.TEST_ROSTER, raw.TEST_ROSTER);
  assert.ok(!Object.hasOwn(account, "TELEGRAM_BOT_TOKEN"));
  assert.ok(!Object.hasOwn(account, "TEST_COLLECTION_FETCH"));
  const telegram = backendConfig(raw, "telegram");
  assert.ok(!Object.hasOwn(telegram, "BLIZZARD_CLIENT_SECRET"));
  assert.equal(backendConfig(raw, "collection").TEST_COLLECTION_FETCH, raw.TEST_COLLECTION_FETCH);
  assert.equal(raw.COLLECTION_ENABLED, true);
  assert.equal(Object.keys(raw).includes("COLLECTION_REF"), false);
});
test("disabled or incomplete optional integrations need no credentials and never enable from truthy flags", async () => {
  for (const flag of [undefined, "false", true, "TRUE", "1"]) {
    const env = { DB: localDB(), TELEGRAM_ENABLED: flag };
    assert.equal(telegramConfigured(env), false);
    assert.equal(accountConfigured(env), false);
    const response = await worker.handle(new Request("https://fixture/auth/status"), env);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).configured, false);
    const session = await worker.handle(new Request("https://fixture/account/session"), env);
    assert.equal((await session.json()).authenticated, false);
    env.DB.close();
  }
  assert.equal(telegramConfigured({ TELEGRAM_ENABLED: "true" }), false);
  assert.equal(
    accountConfigured({ BLIZZARD_CLIENT_ID: "fixture", BLIZZARD_CLIENT_SECRET: "fixture", BNET_TOKEN_KEY: "invalid" }),
    false,
  );
});
test("feature-specific validation preserves account and group/supergroup/channel acceptance", () => {
  assert.equal(
    accountConfigured({
      BLIZZARD_CLIENT_ID: "fixture",
      BLIZZARD_CLIENT_SECRET: "fixture",
      BNET_TOKEN_KEY: "ab".repeat(32),
    }),
    true,
  );
  for (const type of ["group", "supergroup", "channel"]) {
    assert.equal(
      telegramConfigured({
        TELEGRAM_ENABLED: "true",
        TELEGRAM_BOT_TOKEN: "12345:" + "x".repeat(30),
        TELEGRAM_CHAT_ID: "-10012345",
        TELEGRAM_CHAT_TYPE: type,
      }),
      true,
    );
  }
  assert.equal(
    telegramConfigured({
      TELEGRAM_ENABLED: "true",
      TELEGRAM_BOT_TOKEN: "12345:" + "x".repeat(30),
      TELEGRAM_CHAT_ID: "100",
      TELEGRAM_CHAT_TYPE: "channel",
    }),
    false,
  );
});
test("announcement destination defaults and isolated-test safeguards stay unchanged", () => {
  assert.equal(telegramAppURL({}), "https://guildbase-api.personal-migration.workers.dev/app/");
  assert.equal(telegramAppURL({ GUILDBASE_ENV: "test" }), null);
  assert.equal(
    telegramAppURL({ GUILDBASE_ENV: "test", APP_URL: "https://guildbase-api.personal-migration.workers.dev/app/" }),
    null,
  );
  assert.equal(
    telegramAppURL({ GUILDBASE_ENV: "test", APP_URL: "https://isolated.invalid/app/" }),
    "https://isolated.invalid/app/",
  );
  assert.equal(telegramAppURL({ APP_URL: "https://isolated.invalid/app/?token=fixture-only" }), null);
});
test("configuration errors identify only fields and preserve unrelated public/disabled service paths", async () => {
  const privateValue = "fixture-only-invalid-value";
  for (const env of [{ ROSTER_URL: privateValue }, { DB: {} }, { ASSETS: {} }]) {
    const r = await worker.handle(new Request("https://fixture/app/service.json"), env);
    assert.equal(r.status, 503);
    const body = await r.text();
    assert.ok(!body.includes(privateValue));
    assert.match(body, /ROSTER_URL|DB|ASSETS/);
  }
  const r = await worker.handle(new Request("https://fixture/app/service.json"), {});
  assert.equal(r.status, 200);
  const disabled = await worker.handle(new Request("https://fixture/collection/status"), {
    DB: { prepare() {}, batch() {} },
  });
  assert.equal(disabled.status, 503);
  assert.match((await disabled.json()).error, /non ancora configurato/);
});
test("Node aliases retain localhost defaults, organizer requirements and admin HTTPS policy", () => {
  const raw = { GUILDBASE_ORGANIZER_KEY: "isolated-fixture-key-00000000000000000" };
  const c = localConfig(raw);
  assert.equal(c.ORGANIZER_KEY, raw.GUILDBASE_ORGANIZER_KEY);
  assert.equal(c.ROSTER_URL, "http://127.0.0.1:8080/data/site.json");
  assert.equal(c.COLLECTION_ENABLED, "false");
  assert.equal(
    localConfig({ ...raw, GUILDBASE_ROSTER_URL: "https://fixture/roster.json" }).ROSTER_URL,
    "https://fixture/roster.json",
  );
  assert.throws(() => localConfig({}), /GUILDBASE_ORGANIZER_KEY/);
  assert.equal(
    adminConfig({ ...raw, GUILDBASE_API_URL: "http://localhost:8787" }).base.origin,
    "http://localhost:8787",
  );
  assert.throws(() => adminConfig({ ...raw, GUILDBASE_API_URL: "http://remote.invalid" }), /HTTPS/);
});
test("all consumed deployment variables/bindings are inventoried and service modules no longer duplicate fallback URLs", async () => {
  const fs = await import("node:fs/promises");
  for (const name of ["worker", "account", "auction", "collection", "telegram"]) {
    const source = await fs.readFile(new URL("../backend/" + name + ".mjs", import.meta.url), "utf8");
    for (const match of source.matchAll(/env\.([A-Z][A-Z_0-9]*)/g))
      assert.ok(BACKEND_FIELDS.includes(match[1]), name + ": " + match[1]);
    assert.ok(!source.includes('env.ROSTER_URL || "https://'));
    assert.ok(!source.includes('env.CATALOG_URL || "https://'));
  }
});

test("absent isolated ROSTER_URL never opts into a production/network fallback", async () => {
  let remote = 0,
    local = 0;
  const env = {
    GUILDBASE_ENV: "test",
    ISOLATED_GAME_DATA: "true",
    ASSETS: {
      fetch: async () => {
        local++;
        return Response.json({ bundled: true });
      },
    },
    TEST_GAME_FETCH: async () => {
      remote++;
      throw Error("no external lookup allowed");
    },
  };
  const r = await worker.handle(new Request("https://fixture/app/data/site.json"), env);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).bundled, true);
  assert.equal(remote, 0);
  assert.equal(local, 1);
});
