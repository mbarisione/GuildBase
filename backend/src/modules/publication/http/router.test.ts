import assert from "node:assert/strict";
import { test } from "node:test";
import type { AssetStore } from "../../../shared/application/assets.ts";
import { sha256Hex } from "../../../shared/infrastructure/web-crypto.ts";
import { createPublicationRouter } from "./router.ts";

const ctx = { now: new Date(), cors: {} };

interface Recorded {
  readonly name: string;
  readonly url: string;
  readonly ttl: number | undefined;
  readonly headers: Headers;
}

function setup(options: { assets?: boolean; game?: (name: string) => Response } = {}) {
  const gameCalls: Recorded[] = [];
  const assetCalls: Request[] = [];
  const assets: AssetStore = {
    fetch: async (request) => {
      assetCalls.push(request);
      return new Response(`asset:${new URL(request.url).pathname}`, {
        headers: { "Content-Type": "text/plain", ETag: '"asset"', "Cache-Control": "max-age=1", Server: "origin" },
      });
    },
  };
  const route = createPublicationRouter({
    assets: options.assets === false ? undefined : assets,
    gameResponse: async (name, url, ttl, headers) => {
      gameCalls.push({ name, url, ttl, headers: new Headers(headers) });
      return (
        options.game ??
        (() =>
          Response.json(
            { ok: true },
            { headers: { ETag: '"game"', "Last-Modified": "yesterday", "Set-Cookie": "x=1" } },
          ))
      )(name);
    },
    sha256Hex,
  });
  const get = (path: string, init: RequestInit = {}) => route(new Request("https://fixture" + path, init), ctx);
  return { route, get, gameCalls, assetCalls };
}

test("/app redirects every method to /app/ with 303, other paths are not handled", async () => {
  const { route, get } = setup();
  for (const method of ["GET", "POST", "DELETE"]) {
    const response = await route(new Request("https://fixture/app?x=1", { method }), ctx);
    assert.equal(response?.status, 303);
    assert.equal(response?.headers.get("Location"), "https://fixture/app/");
  }
  for (const path of ["/", "/application", "/appx/", "/agenda"]) assert.equal(await get(path), null, path);
});

test("only GET requests under /app/ are served; other methods fall through", async () => {
  const { route } = setup();
  for (const method of ["POST", "PUT", "HEAD"])
    assert.equal(await route(new Request("https://fixture/app/index.html", { method }), ctx), null, method);
});

test("service.json is derived from the request origin with a strong ETag and 304 revalidation", async () => {
  const { get } = setup();
  const first = await get("/app/service.json");
  assert.equal(first?.status, 200);
  assert.deepEqual(await first?.json(), { api_url: "https://fixture", auth_mode: "battlenet" });
  assert.equal(first?.headers.get("Cache-Control"), "public, no-cache");
  assert.equal(first?.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(first?.headers.get("Content-Type"), "application/json; charset=utf-8");
  const etag = first?.headers.get("ETag") ?? "";
  assert.match(etag, /^"[a-f0-9]{64}"$/);
  const unchanged = await get("/app/service.json", { headers: { "If-None-Match": etag } });
  assert.equal(unchanged?.status, 304);
  assert.equal(unchanged?.headers.get("Cache-Control"), "public, no-cache");
  assert.equal(unchanged?.headers.get("ETag"), etag);
  assert.equal((await get("/app/service.json", { headers: { "If-None-Match": '"other"' } }))?.status, 200);
  const other = new Request("https://other.example/app/service.json");
  assert.notEqual((await setup().route(other, ctx))?.headers.get("ETag"), etag);
});

test("game data forwards only validators, keeps only validators back, and sets the exact cache policy", async () => {
  const { get, gameCalls } = setup();
  const response = await get("/app/data/site.json", {
    headers: { "If-None-Match": '"v"', "If-Modified-Since": "today", Cookie: "secret", Authorization: "Bearer x" },
  });
  assert.equal(response?.status, 200);
  assert.deepEqual(
    gameCalls.map(({ name, url, ttl }) => ({ name, url, ttl })),
    [{ name: "site.json", url: "https://mbarisione.github.io/GuildBase/data/site.json", ttl: 60 }],
  );
  assert.deepEqual([...(gameCalls[0]?.headers.keys() ?? [])].sort(), ["if-modified-since", "if-none-match"]);
  assert.equal(response?.headers.get("Cache-Control"), "public, no-cache");
  assert.equal(response?.headers.get("ETag"), '"game"');
  assert.equal(response?.headers.get("Last-Modified"), "yesterday");
  assert.equal(response?.headers.get("Set-Cookie"), null);
  assert.equal(response?.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response?.headers.get("Content-Type"), "application/json; charset=utf-8");
});

test("craftables are immutable and every other game file revalidates", async () => {
  const { get } = setup();
  assert.equal(
    (await get("/app/data/craftables.0123456789ab.json"))?.headers.get("Cache-Control"),
    "public, max-age=31536000, immutable",
  );
  for (const name of ["dashboard", "players", "dungeons"])
    assert.equal((await get(`/app/data/${name}.json`))?.headers.get("Cache-Control"), "public, no-cache", name);
});

test("a 304 from the game source stays a 304 and a failure becomes an uncached 503", async () => {
  const notModified = setup({ game: () => new Response(null, { status: 304, headers: { ETag: '"game"' } }) });
  const response = await notModified.get("/app/data/site.json");
  assert.equal(response?.status, 304);
  assert.equal(response?.headers.get("ETag"), '"game"');
  const down = setup({ game: () => new Response("x", { status: 500 }) });
  const failed = await down.get("/app/data/site.json");
  assert.equal(failed?.status, 503);
  assert.equal(failed?.headers.get("Cache-Control"), "no-store");
  assert.equal(await failed?.text(), "Published game data unavailable");
});

test("static assets get the security headers and the exact cache policy", async () => {
  const { get, assetCalls } = setup();
  const index = await get("/app/");
  assert.equal(index?.status, 200);
  assert.equal(new URL(assetCalls[0]?.url ?? "").pathname, "/index.html");
  assert.equal(index?.headers.get("Cache-Control"), "no-store");
  assert.equal(index?.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(index?.headers.get("X-Frame-Options"), "DENY");
  assert.equal(index?.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(index?.headers.get("ETag"), '"asset"');
  assert.equal(index?.headers.get("Server"), "origin");
  assert.equal((await get("/app/app.js"))?.headers.get("Cache-Control"), "public, no-cache");
  assert.equal(
    (await get("/app/app.js?v=0123456789ab"))?.headers.get("Cache-Control"),
    "public, max-age=31536000, immutable",
  );
  assert.equal((await get("/app/app.js?v=nope"))?.headers.get("Cache-Control"), "public, no-cache");
  assert.equal(
    (await get("/app/data/reference/profession-1.0123456789ab.json"))?.headers.get("Cache-Control"),
    "public, max-age=31536000, immutable",
  );
  assert.equal((await get("/app/index.html?v=0123456789ab"))?.headers.get("Cache-Control"), "no-store");
});

test("asset requests forward only validators, as GET, and keep the query string", async () => {
  const { get, assetCalls } = setup();
  await get("/app/styles.css?v=0123456789ab", { headers: { "If-None-Match": '"a"', Cookie: "secret" } });
  const forwarded = assetCalls[0];
  assert.equal(forwarded?.method, "GET");
  assert.equal(forwarded?.headers.get("If-None-Match"), '"a"');
  assert.equal(forwarded?.headers.get("Cookie"), null);
  assert.equal(new URL(forwarded?.url ?? "").search, "?v=0123456789ab");
});

test("unknown paths are 404 before assets are consulted, and a missing ASSETS binding is a 503", async () => {
  const { get, assetCalls } = setup();
  for (const path of ["/app/nope", "/app/data/reference/nope.json", "/app/data/players.json.bak"]) {
    const response = await get(path);
    assert.equal(response?.status, 404, path);
    assert.equal(await response?.text(), "Not found");
  }
  assert.equal(assetCalls.length, 0);
  const bare = setup({ assets: false });
  assert.equal((await bare.get("/app/nope"))?.status, 404);
  const missing = await bare.get("/app/index.html");
  assert.equal(missing?.status, 503);
  assert.equal(await missing?.text(), "Account app not configured");
});
