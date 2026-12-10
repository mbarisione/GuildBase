import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mock, test } from "node:test";
import { createFilesystemAssetStore, resolveAssetPath } from "./assets.ts";
import { createBackgroundRunner } from "./background.ts";
import { lastForwarded, rewriteRequest } from "./request-headers.ts";
import { CLEANUP_CRON, dueCrons, startScheduler } from "./scheduler.ts";
import { startServer } from "./server.ts";
import { describeSettings, readNodeSettings } from "./settings.ts";

const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), "guildbase-node-"));

test("asset paths cannot leave the root", () => {
  const root = path.resolve("/srv/dist");
  assert.equal(resolveAssetPath(root, "/"), path.join(root, "index.html"));
  assert.equal(resolveAssetPath(root, "/app.js"), path.join(root, "app.js"));
  assert.equal(resolveAssetPath(root, "/../etc/passwd"), null);
  assert.equal(resolveAssetPath(root, "/a/../../etc/passwd"), null);
});

test("the filesystem asset store serves known types and 404s elsewhere", async () => {
  const dir = temporary();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>hi</p>");
  fs.writeFileSync(path.join(dir, "data.json"), "{}");
  fs.writeFileSync(path.join(dir, "blob.bin"), "x");
  fs.mkdirSync(path.join(dir, "folder"));
  const store = createFilesystemAssetStore(dir);
  const get = (pathname: string) => store.fetch(new Request("https://x.test" + pathname));
  assert.equal((await get("/")).headers.get("Content-Type"), "text/html; charset=utf-8");
  assert.equal((await get("/data.json")).headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.equal((await get("/blob.bin")).headers.get("Content-Type"), "application/octet-stream");
  assert.equal((await get("/missing.js")).status, 404);
  assert.equal((await get("/folder")).status, 404);
  assert.equal((await get("/..%2f..%2fsecret")).status, 404);
});

test("the background runner tracks tasks, swallows rejections and drains", async () => {
  const runner = createBackgroundRunner();
  let finished = false;
  runner.waitUntil(
    new Promise<void>((resolve) =>
      setTimeout(() => {
        finished = true;
        resolve();
      }, 20),
    ),
  );
  runner.waitUntil(Promise.reject(new Error("ignored")));
  assert.equal(runner.pending, 2);
  await runner.drain();
  assert.equal(finished, true);
  assert.equal(runner.pending, 0);
});

test("the every-minute cron is always due, cleanup only at minute 31 of every third UTC hour", () => {
  assert.deepEqual(dueCrons(new Date("2026-12-05T10:10:00Z")), ["* * * * *"]);
  assert.deepEqual(dueCrons(new Date("2026-12-05T03:31:00Z")), ["* * * * *", CLEANUP_CRON]);
  assert.deepEqual(dueCrons(new Date("2026-12-05T00:31:00Z")), ["* * * * *", CLEANUP_CRON]);
  assert.deepEqual(dueCrons(new Date("2026-12-05T04:31:00Z")), ["* * * * *"]);
  assert.deepEqual(dueCrons(new Date("2026-12-05T03:30:00Z")), ["* * * * *"]);
});

test("the scheduler drains at start, then every minute, never overlapping a cron with itself", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-05T02:30:30Z") });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  try {
    const runs: string[] = [];
    let release: (() => void) | undefined;
    const scheduler = startScheduler({
      background: createBackgroundRunner(),
      run: async (cron) => {
        runs.push(cron);
        if (runs.length === 1) await new Promise<void>((resolve) => (release = resolve));
      },
    });
    assert.deepEqual(runs, ["* * * * *"]);
    mock.timers.tick(30_000);
    await flush();
    assert.deepEqual(runs, ["* * * * *"]);
    release?.();
    await flush();
    mock.timers.tick(60_000);
    await flush();
    assert.deepEqual(runs, ["* * * * *", "* * * * *"]);
    for (let minute = 0; minute < 59; minute++) {
      mock.timers.tick(60_000);
      await flush();
    }
    assert.equal(runs.filter((cron) => cron === CLEANUP_CRON).length, 1);
    assert.equal(runs.filter((cron) => cron === "* * * * *").length, 61);
    scheduler.stop();
    const before = runs.length;
    mock.timers.tick(120_000);
    await flush();
    assert.equal(runs.length, before);
  } finally {
    mock.timers.reset();
  }
});

test("client address handling strips spoofed headers and honours only the trusted one", async () => {
  const request = (headers: Record<string, string>) => new Request("http://internal/x", { headers });
  const base = { publicOrigin: undefined, trustedClientIpHeader: undefined };
  const direct = rewriteRequest(request({ "CF-Connecting-IP": "6.6.6.6" }), { ...base, remoteAddress: "10.0.0.5" });
  assert.equal(direct.headers.get("cf-connecting-ip"), "10.0.0.5");
  const proxied = rewriteRequest(
    request({ "X-Forwarded-For": "6.6.6.6, 203.0.113.9", "CF-Connecting-IP": "6.6.6.6" }),
    {
      ...base,
      trustedClientIpHeader: "X-Forwarded-For",
      remoteAddress: "10.0.0.5",
    },
  );
  assert.equal(proxied.headers.get("cf-connecting-ip"), "203.0.113.9");
  const absent = rewriteRequest(request({ "CF-Connecting-IP": "6.6.6.6" }), {
    ...base,
    trustedClientIpHeader: "X-Real-IP",
    remoteAddress: "10.0.0.5",
  });
  assert.equal(absent.headers.get("cf-connecting-ip"), null);
  assert.equal(lastForwarded(null), undefined);
});

test("PUBLIC_ORIGIN rewrites the origin and keeps method, path, query and body", async () => {
  const incoming = new Request("http://internal:8787/reserve?x=1", { method: "POST", body: '{"a":1}' });
  const rewritten = rewriteRequest(incoming, {
    publicOrigin: "https://api.example.com",
    trustedClientIpHeader: undefined,
    remoteAddress: undefined,
  });
  assert.equal(rewritten.url, "https://api.example.com/reserve?x=1");
  assert.equal(rewritten.method, "POST");
  assert.equal(await rewritten.text(), '{"a":1}');
});

test("settings read aliases, defaults and redact secrets", () => {
  const dir = temporary();
  const settings = readNodeSettings(
    { GUILDBASE_ROSTER_URL: "https://r.test/site.json", TELEGRAM_BOT_TOKEN: "abc", PORT: "9000", DATA_DIR: dir },
    dir,
  );
  assert.equal(settings.port, 9000);
  assert.equal(settings.host, "127.0.0.1");
  assert.equal(settings.bindings.ROSTER_URL, "https://r.test/site.json");
  assert.equal(settings.bindings.ALLOWED_ORIGINS, "http://127.0.0.1:8080,http://localhost:8080");
  const text = describeSettings(settings).join("\n");
  assert.match(text, /TELEGRAM_BOT_TOKEN: \*\*\*/);
  assert.doesNotMatch(text, /abc/);
  assert.throws(() => readNodeSettings({ ORGANIZER_KEY: "short", DATA_DIR: dir }, dir), /at least 32/);
  assert.throws(() => readNodeSettings({ PORT: "nope", DATA_DIR: dir }, dir), /PORT/);
});

test("a Battle.net key is generated and persisted only in dev mode", () => {
  const dir = temporary();
  const env = { BLIZZARD_CLIENT_ID: "id", DATA_DIR: dir };
  const first = readNodeSettings(env, dir, "generate");
  const second = readNodeSettings(env, dir, "generate");
  assert.match(String(first.bindings.BNET_TOKEN_KEY), /^[a-f0-9]{64}$/);
  assert.equal(second.bindings.BNET_TOKEN_KEY, first.bindings.BNET_TOKEN_KEY);
  assert.deepEqual(first.generatedSecrets, ["BNET_TOKEN_KEY"]);
  assert.deepEqual(second.generatedSecrets, []);
  assert.equal(fs.statSync(path.join(dir, "dev-secrets.json")).mode & 0o777, 0o600);
  assert.equal(readNodeSettings({ DATA_DIR: temporary() }, dir, "generate").bindings.BNET_TOKEN_KEY, undefined);
});

test("a corrupt dev secrets file fails loudly and is never regenerated", () => {
  const file = path.join(temporary(), "dev-secrets.json");
  const dir = path.dirname(file);
  const env = { BLIZZARD_CLIENT_ID: "id", DATA_DIR: dir };
  for (const content of ["{not json", "[]", '{"BNET_TOKEN_KEY":"short"}', '{"BNET_TOKEN_KEY":1}']) {
    fs.writeFileSync(file, content);
    assert.throws(() => readNodeSettings(env, dir, "generate"), /dev-secrets\.json is corrupt/);
    assert.equal(fs.readFileSync(file, "utf8"), content);
  }
});

test("outside dev mode nothing is generated and missing secrets are listed", () => {
  const dir = temporary();
  const env = { BLIZZARD_CLIENT_ID: "id", TELEGRAM_ENABLED: "true", DATA_DIR: dir };
  assert.throws(
    () => readNodeSettings(env, dir),
    /Missing required secrets: BLIZZARD_CLIENT_SECRET, BNET_TOKEN_KEY, TELEGRAM_BOT_TOKEN\./,
  );
  assert.throws(() => readNodeSettings({ ...env, BNET_TOKEN_KEY: "short" }, dir), /BNET_TOKEN_KEY \(must be 64/);
  assert.equal(fs.existsSync(path.join(dir, "dev-secrets.json")), false);
  const complete = {
    ...env,
    BLIZZARD_CLIENT_SECRET: "s",
    BNET_TOKEN_KEY: "a".repeat(64),
    TELEGRAM_BOT_TOKEN: "t",
  };
  assert.equal(readNodeSettings(complete, dir).bindings.BNET_TOKEN_KEY, "a".repeat(64));
  assert.equal(readNodeSettings(env, dir, "ignore").bindings.BLIZZARD_CLIENT_ID, "id");
});

test("dev mode boots with missing secrets for enabled features and warns in the startup summary", () => {
  const dir = temporary();
  const env = { BLIZZARD_CLIENT_ID: "id", TELEGRAM_ENABLED: "true", ORGANIZERS_ENABLED: "true", DATA_DIR: dir };
  const settings = readNodeSettings(env, dir, "generate");
  assert.deepEqual(settings.generatedSecrets, ["BNET_TOKEN_KEY"]);
  assert.deepEqual(settings.missingSecrets, ["BLIZZARD_CLIENT_SECRET", "TELEGRAM_BOT_TOKEN", "ORGANIZER_KEY"]);
  const warnings = describeSettings(settings).filter((line) => line.startsWith("warning: "));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] as string, /BLIZZARD_CLIENT_SECRET, TELEGRAM_BOT_TOKEN, ORGANIZER_KEY/);
  assert.doesNotMatch(warnings[0] as string, /BNET_TOKEN_KEY/);
  const complete = readNodeSettings(
    { ...env, BLIZZARD_CLIENT_SECRET: "s", TELEGRAM_BOT_TOKEN: "t", ORGANIZER_KEY: "k".repeat(32) },
    dir,
    "generate",
  );
  assert.deepEqual(complete.missingSecrets, []);
  assert.deepEqual(
    describeSettings(complete).filter((line) => line.startsWith("warning: ")),
    [],
  );
  assert.deepEqual(readNodeSettings(env, dir, "ignore").missingSecrets, []);
});

test("collection without a GitHub token starts read-only with a warning", () => {
  const dir = temporary();
  const settings = readNodeSettings({ COLLECTION_ENABLED: "true", DATA_DIR: dir }, dir);
  assert.ok(describeSettings(settings).some((line) => line.startsWith("warning: GITHUB_COLLECTION_TOKEN unset")));
});

test("the server serves /healthz and the API, then shuts down cleanly", async () => {
  const dir = temporary();
  const settings = { ...readNodeSettings({ DATA_DIR: dir, PORT: "0", ASSETS_DIR: dir }, dir) };
  const running = await startServer(settings);
  try {
    const base = `http://127.0.0.1:${running.port}`;
    const health = await fetch(base + "/healthz");
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });
    const agenda = await fetch(base + "/agenda");
    assert.equal(agenda.status, 200);
    assert.equal(agenda.headers.get("content-type"), "application/json; charset=utf-8");
    const body = (await agenda.json()) as { timezone: string };
    assert.equal(body.timezone, "Europe/Rome");
    const rejected = await fetch(base + "/agenda", { headers: { Origin: "https://evil.test" } });
    assert.equal(rejected.status, 403);
  } finally {
    await running.close();
  }
});
