import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAccount } from "../../tests/support/session.mjs";
import { createApp, handleFetch, runScheduled, TELEGRAM_DRAIN_CRON } from "./app.ts";
import type { AppDeps, ModuleApis } from "./deps.ts";
import { createNodeSqliteDatabase } from "./platform/node/sqlite-database.ts";
import type { RequestContext } from "./shared/application/request-context.ts";
import type { SqlDatabase } from "./shared/application/sql.ts";
import { parseConfig } from "./shared/config.ts";
import { AppError } from "./shared/domain/app-error.ts";
import { createFakeBackground, createTestDeps } from "./testing/fakes.ts";

const NOW = new Date("2026-12-05T20:00:00Z");
const miss = async () => null;

function deps(overrides: Record<string, unknown> = {}, options: { db?: boolean; origins?: string } = {}) {
  const calls: string[] = [];
  const traced =
    (name: string, result: () => Promise<Response | null> = miss) =>
    async () => {
      calls.push(name);
      return result();
    };
  const apis = {
    publication: { route: traced("publication") },
    collection: { route: traced("collection") },
    maintenance: {
      cleanup: async () => {
        calls.push("cleanup");
      },
    },
    accounts: { route: traced("accounts") },
    auction: { route: traced("auction") },
    booking: { route: traced("booking", async () => new Response("booked")) },
    telegram: {},
    ...overrides,
  } as unknown as ModuleApis;
  const app = createApp({
    config: parseConfig({ ALLOWED_ORIGINS: options.origins ?? "https://app.test" }),
    db: options.db === false ? undefined : ({} as SqlDatabase),
    assets: undefined,
    http: {} as AppDeps["http"],
    jwks: undefined,
    background: undefined,
    apis,
  });
  return { calls, send: (request: Request) => app(request, { now: NOW }) };
}

const get = (path: string, headers: Record<string, string> = {}) => new Request("https://api.test" + path, { headers });

test("modules run in the documented order and the first response wins", async () => {
  const { calls, send } = deps();
  assert.equal(await (await send(get("/agenda"))).text(), "booked");
  assert.deepEqual(calls, ["publication", "collection", "cleanup", "accounts", "auction", "booking"]);
});

test("a publication response skips the database and everything after it", async () => {
  const { calls, send } = deps(
    { publication: { route: async () => new Response("page") } },
    {
      db: false,
    },
  );
  assert.equal(await (await send(get("/app"))).text(), "page");
  assert.deepEqual(calls, []);
});

test("a missing database answers 503 after publication has declined", async () => {
  const { calls, send } = deps({}, { db: false });
  const response = await send(get("/agenda"));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "Servizio condiviso non configurato." });
  assert.deepEqual(calls, ["publication"]);
});

test("collection answers before cleanup runs", async () => {
  const { calls, send } = deps({ collection: { route: async () => new Response("snapshot") } });
  await send(get("/data"));
  assert.deepEqual(calls, ["publication"]);
});

test("booking is terminal: whatever it returns is the answer", async () => {
  const { calls, send } = deps({ booking: { route: async () => new Response("late", { status: 418 }) } });
  const response = await send(get("/anything"));
  assert.equal(response.status, 418);
  assert.deepEqual(calls, ["publication", "collection", "cleanup", "accounts", "auction"]);
});

test("unknown routes are decided by booking: 401 when signed out, 405 for GET, 404 for an authenticated POST", async () => {
  const host = "https://fixture.invalid";
  const now = new Date("2026-12-05T20:00:00Z");
  const db = createNodeSqliteDatabase();
  try {
    const user = await seedAccount(db, { id: "user-a", characterIds: ["a"], now });
    const { deps: composed } = createTestDeps({ db });
    const app = createApp(composed);
    const send = (method: string, authenticated: boolean) =>
      app(
        new Request(host + "/nope", {
          method,
          headers: {
            ...(authenticated ? user.headers(host, method) : {}),
            ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
          },
          body: method === "POST" ? "{}" : undefined,
        }),
        { now },
      );
    const signedOut = await send("POST", false);
    assert.equal(signedOut.status, 401);
    assert.deepEqual(await signedOut.json(), { error: "Accedi con Battle.net per continuare." });
    const wrongMethod = await send("GET", true);
    assert.equal(wrongMethod.status, 405);
    assert.deepEqual(await wrongMethod.json(), { error: "Metodo non supportato." });
    const unknown = await send("POST", true);
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { error: "Operazione non trovata." });
  } finally {
    db.close();
  }
});

test("unlisted origins are rejected before any module runs", async () => {
  const { calls, send } = deps();
  const response = await send(get("/agenda", { Origin: "https://evil.test" }));
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "Origine non autorizzata." });
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.deepEqual(calls, []);
});

test("OPTIONS from an allowed origin answers 204 with CORS headers", async () => {
  const { calls, send } = deps();
  const response = await send(
    new Request("https://api.test/agenda", { method: "OPTIONS", headers: { Origin: "https://app.test" } }),
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://app.test");
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "GET, POST, OPTIONS");
  assert.deepEqual(calls, []);
});

test("errors carry their status and message, anything else is a generic 503, both with CORS", async () => {
  const known = deps({
    accounts: { route: async () => Promise.reject(new AppError(409, "Conflitto")) },
  });
  const conflict = await known.send(get("/x", { Origin: "https://app.test" }));
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: "Conflitto" });
  assert.equal(conflict.headers.get("Access-Control-Allow-Origin"), "https://app.test");

  const plain = Object.assign(new Error("boom"), { status: 418 });
  const legacy = deps({ accounts: { route: async () => Promise.reject(plain) } });
  assert.equal((await legacy.send(get("/x"))).status, 418);

  const unknown = deps({ accounts: { route: async () => Promise.reject(new Error("boom")) } });
  const failed = await unknown.send(get("/x"));
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: "Servizio condiviso temporaneamente non disponibile." });
});

test("same-origin requests are accepted even when not listed", async () => {
  const { send } = deps({
    booking: { route: async (_request: Request, ctx: RequestContext) => new Response("booked", { headers: ctx.cors }) },
  });
  const response = await send(get("/agenda", { Origin: "https://api.test" }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://api.test");
});

function telegramFixture(options: {
  configured: boolean;
  status?: number;
  background?: boolean;
  drainFails?: boolean;
}) {
  const events: string[] = [];
  const background = options.background === false ? undefined : createFakeBackground();
  const response = new Response("{}", { status: options.status ?? 200 });
  const target = {
    config: parseConfig({}),
    db: {} as SqlDatabase,
    assets: undefined,
    http: {},
    jwks: undefined,
    background,
    apis: {
      publication: { route: async () => response },
      telegram: {
        configured: () => options.configured,
        drain: async () => {
          events.push("drain");
          if (options.drainFails) throw new Error("telegram down");
          return { state: "ok" };
        },
      },
      maintenance: {
        cleanup: async () => {
          events.push("cleanup");
        },
      },
    },
  } as unknown as AppDeps;
  return { target, events, background };
}

const post = () => new Request("https://api.test/app", { method: "POST" });

test("a successful POST with Telegram configured schedules a drain after the response", async () => {
  const { target, events, background } = telegramFixture({ configured: true });
  assert.equal((await handleFetch(target, post())).status, 200);
  assert.equal(background?.tasks.length, 1);
  await background?.settled();
  assert.deepEqual(events, ["drain"]);
});

test("no drain for GET, failed POST, unconfigured Telegram or a missing scheduler", async () => {
  for (const [name, setup, request] of [
    ["GET", telegramFixture({ configured: true }), new Request("https://api.test/app")],
    ["failed POST", telegramFixture({ configured: true, status: 409 }), post()],
    ["unconfigured", telegramFixture({ configured: false }), post()],
    ["no background", telegramFixture({ configured: true, background: false }), post()],
  ] as const) {
    await handleFetch(setup.target, request);
    assert.equal(setup.background?.tasks.length ?? 0, 0, name);
    assert.deepEqual(setup.events, [], name);
  }
});

test("a failing drain never fails the request", async () => {
  const { target, background } = telegramFixture({ configured: true, drainFails: true });
  assert.equal((await handleFetch(target, post())).status, 200);
  await background?.settled();
  assert.equal(background?.tasks.length, 1);
});

test("the every-minute cron drains Telegram, any other cron runs cleanup, errors are swallowed", async () => {
  const { target, events } = telegramFixture({ configured: true });
  await runScheduled(target, TELEGRAM_DRAIN_CRON);
  await runScheduled(target, "31 */3 * * *");
  await runScheduled(target, "anything else");
  assert.deepEqual(events, ["drain", "cleanup", "cleanup"]);
  const failing = telegramFixture({ configured: true, drainFails: true });
  await assert.doesNotReject(runScheduled(failing.target, TELEGRAM_DRAIN_CRON));
});
