import type { AssetStore } from "../../../shared/application/assets.ts";
import type { HttpClient } from "../../../shared/application/http-client.ts";
import { fixture, type FixtureOptions, type Handle, type ScenarioSet } from "../query-scenarios.ts";

const SITE = JSON.stringify({ members: [{ id: "a" }], last_success_at: "2026-12-05T19:00:00Z" });
const SNAPSHOT_ETAG = '"game-etag"';

const assets: AssetStore = {
  fetch: async (request) =>
    new Response(`asset:${new URL(request.url).pathname}`, {
      headers: { "Content-Type": "text/plain", ETag: '"asset-etag"' },
    }),
};

const gameClient =
  (missing: readonly string[] = []): HttpClient =>
  async (url, init) => {
    const name = new URL(url).pathname.split("/").pop() ?? "";
    if (missing.includes(name)) return new Response("missing", { status: 404 });
    if (new Headers(init?.headers).get("If-None-Match") === SNAPSHOT_ETAG) return new Response(null, { status: 304 });
    return new Response(name === "site.json" ? SITE : "{}", {
      headers: {
        "Content-Type": "application/json",
        ETag: SNAPSHOT_ETAG,
        "Last-Modified": "Sat, 05 Dec 2026 19:00:00 GMT",
      },
    });
  };

const DATA = ["site", "dashboard", "players", "dungeons"].map((name) => `/app/data/${name}.json`);
const CRAFTABLES = "/app/data/craftables.0123456789ab.json";

async function publicationRoutes(handle: Handle) {
  const { steps, call, close } = await fixture(handle, { env: { ASSETS: assets, TEST_GAME_FETCH: gameClient() } });
  await call("GET /app", "GET", "/app");
  await call("POST /app", "POST", "/app", { body: {} });
  await call("GET /app/", "GET", "/app/");
  for (const path of ["/app/index.html", "/app/app.js", "/app/styles.css", "/app/data/catalog.json"])
    await call(`GET ${path}`, "GET", path);
  await call("GET /app/assets/game/class-1.jpg", "GET", "/app/assets/game/class-1.jpg");
  await call("GET /app/app.js versioned", "GET", "/app/app.js?v=0123456789ab");
  await call("GET /app/data/reference/profession", "GET", "/app/data/reference/profession-1.0123456789ab.json");
  await call("GET /app/data/reference/license", "GET", "/app/data/reference/license-eglink.0123456789ab.txt");
  const service = await call("GET /app/service.json", "GET", "/app/service.json");
  await call("GET /app/service.json not modified", "GET", "/app/service.json", {
    headers: { "If-None-Match": service.headers.get("ETag") ?? "" },
  });
  for (const path of [...DATA, CRAFTABLES]) await call(`GET ${path}`, "GET", path);
  await call("GET /app/data/site.json not modified", "GET", "/app/data/site.json", {
    headers: { "If-None-Match": SNAPSHOT_ETAG },
  });
  await call("GET /app/nope", "GET", "/app/nope");
  await call("GET /app/data/reference/nope", "GET", "/app/data/reference/nope.json");
  await call("POST /app/data/site.json", "POST", "/app/data/site.json", { body: {} });
  close();
  return steps;
}

async function publicationUnavailable(handle: Handle) {
  const options: FixtureOptions = { env: { TEST_GAME_FETCH: async () => new Response("down", { status: 500 }) } };
  const { steps, call, close } = await fixture(handle, options);
  await call("GET /app/index.html without assets", "GET", "/app/index.html");
  await call("GET /app/data/site.json upstream failure", "GET", "/app/data/site.json");
  close();
  return steps;
}

async function publicationFallback(handle: Handle) {
  const { steps, call, close } = await fixture(handle, {
    env: { ASSETS: assets, TEST_GAME_FETCH: gameClient(["dashboard.json", CRAFTABLES.split("/").pop() ?? ""]) },
  });
  await call("GET /app/data/dashboard.json bundled fallback", "GET", "/app/data/dashboard.json");
  await call("GET /app/data/craftables bundled fallback", "GET", CRAFTABLES);
  await call("GET /app/data/players.json", "GET", "/app/data/players.json");
  close();
  return steps;
}

async function publicationIsolated(handle: Handle) {
  const isolated = { GUILDBASE_ENV: "test", ISOLATED_GAME_DATA: "true", TEST_GAME_FETCH: gameClient() };
  const bundled = await fixture(handle, { env: { ...isolated, ASSETS: assets } });
  for (const path of [...DATA, CRAFTABLES]) await bundled.call(`GET ${path}`, "GET", path);
  bundled.close();
  const live = await fixture(handle, {
    env: { ...isolated, ASSETS: assets, ROSTER_URL: "https://roster.invalid/data/site.json" },
  });
  for (const path of [...DATA, CRAFTABLES]) await live.call(`GET ${path} live roster`, "GET", path);
  live.close();
  const missing = await fixture(handle, { env: isolated });
  await missing.call("GET /app/data/site.json without assets", "GET", "/app/data/site.json");
  missing.close();
  return [...bundled.steps, ...live.steps, ...missing.steps];
}

async function publicationCollection(handle: Handle) {
  const collecting = {
    COLLECTION_ENABLED: "true",
    GUILDBASE_ENV: "test",
    ASSETS: assets,
    TEST_GAME_FETCH: gameClient(["dashboard.json"]),
  };
  const snapshot = await fixture(handle, {
    env: async (inner) => {
      await inner
        .prepare("INSERT INTO collector_metadata(key,value_json) VALUES (?,?)")
        .bind("collection-snapshot:site.json", SITE)
        .run();
      return collecting;
    },
  });
  await snapshot.call("GET /app/data/site.json collected snapshot", "GET", "/app/data/site.json");
  const stored = await snapshot.call("GET /app/data/site.json collected again", "GET", "/app/data/site.json");
  await snapshot.call("GET /app/data/site.json collected not modified", "GET", "/app/data/site.json", {
    headers: { "If-None-Match": stored.headers.get("ETag") ?? "" },
  });
  await snapshot.call("GET /app/data/dashboard.json without collected snapshot", "GET", "/app/data/dashboard.json");
  await snapshot.call("GET /app/data/players.json", "GET", "/app/data/players.json");
  snapshot.close();

  const published = await fixture(handle, {
    env: async (inner) => {
      await inner
        .prepare(
          "INSERT INTO collection_job(id,request_id,run_id,state,requested_at,lease_until,observed_at,error,retry_at) VALUES (1,?,?,?,?,?,?,'',0)",
        )
        .bind("req-1", "1", "succeeded", "2026-12-05T18:00:00Z", 0, "2026-12-05T19:00:00Z")
        .run();
      return { COLLECTION_ENABLED: "true", ASSETS: assets, TEST_GAME_FETCH: gameClient() };
    },
  });
  await published.call("GET /app/data/site.json published version", "GET", "/app/data/site.json");
  await published.call("GET /app/data/dashboard.json published version", "GET", "/app/data/dashboard.json");
  await published.call("GET /app/data/players.json published version", "GET", "/app/data/players.json");
  published.close();
  return [...snapshot.steps, ...published.steps];
}

export const scenarios: ScenarioSet = {
  "publication-routes": publicationRoutes,
  "publication-unavailable": publicationUnavailable,
  "publication-fallback": publicationFallback,
  "publication-isolated": publicationIsolated,
  "publication-collection": publicationCollection,
};
