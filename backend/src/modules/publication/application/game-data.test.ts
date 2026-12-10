import assert from "node:assert/strict";
import { test } from "node:test";
import type { AssetStore } from "../../../shared/application/assets.ts";
import type { HttpClient } from "../../../shared/application/http-client.ts";
import { parseConfig } from "../../../shared/config.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { CATALOG_UNAVAILABLE, INVALID_DUNGEON, ROSTER_STALE, ROSTER_UNAVAILABLE } from "../domain/messages.ts";
import { createGameData } from "./game-data.ts";

const FRESH = { members: [], last_success_at: new Date().toISOString() };
const CATALOG = {
  dungeons: [
    { id: "ara-kara", party_size: 5 },
    { id: "raid", party_size: 20 },
  ],
};

function setup(
  bindings: Record<string, unknown> = {},
  options: {
    snapshot?: Response | null;
    version?: string | null;
    game?: HttpClient;
    assets?: AssetStore;
  } = {},
) {
  const urls: string[] = [];
  const game: HttpClient = options.game ?? (async () => Response.json(FRESH));
  const data = createGameData({
    config: parseConfig(bindings),
    assets: options.assets,
    game: async (url, init) => {
      urls.push(url);
      return game(url, init);
    },
    collection: {
      snapshotResponse: async () => options.snapshot ?? null,
      publishedVersion: async () => options.version ?? null,
    },
  });
  return { data, urls };
}

const status = (code: number) => async () => new Response("x", { status: code });
const failsWith = (code: number, message: string) => (error: unknown) =>
  error instanceof AppError && error.status === code && error.message === message;

test("a collected snapshot is served before any network access", async () => {
  const { data, urls } = setup({}, { snapshot: new Response("collected") });
  assert.equal(await (await data.gameResponse("site.json", "https://game.test/site.json")).text(), "collected");
  assert.deepEqual(urls, []);
});

test("site and dashboard snapshots carry the published collection version", async () => {
  const { data, urls } = setup({}, { version: "v7" });
  await data.gameResponse("site.json", "https://game.test/data/site.json?x=1");
  await data.gameResponse("craftables.0123456789ab.json", "https://game.test/data/craftables.0123456789ab.json");
  assert.deepEqual(urls, [
    "https://game.test/data/site.json?x=1&collection=v7",
    "https://game.test/data/craftables.0123456789ab.json",
  ]);
});

test("isolated test mode never reaches the game host", async () => {
  const assets: AssetStore = { fetch: async (request) => new Response(new URL(request.url).pathname) };
  const isolated = { GUILDBASE_ENV: "test", ISOLATED_GAME_DATA: "true" };
  const { data, urls } = setup(isolated, { assets });
  assert.equal(await (await data.gameResponse("site.json", "https://game.test/site.json")).text(), "/data/site.json");
  assert.deepEqual(urls, []);
  const missing = setup(isolated);
  assert.equal((await missing.data.gameResponse("site.json", "https://game.test/site.json")).status, 503);
});

test("isolated mode prefers a live roster snapshot and falls back to assets", async () => {
  const assets: AssetStore = { fetch: async () => new Response("asset") };
  const bindings = { GUILDBASE_ENV: "test", ISOLATED_GAME_DATA: "true", ROSTER_URL: "https://live.test/data/" };
  const live = setup(bindings, { assets, game: async () => new Response("live") });
  assert.equal(await (await live.data.gameResponse("site.json", "https://x.test/site.json")).text(), "live");
  assert.deepEqual(live.urls, ["https://live.test/data/site.json"]);
  const down = setup(bindings, {
    assets,
    game: async () => {
      throw new Error("offline");
    },
  });
  assert.equal(await (await down.data.gameResponse("site.json", "https://x.test/site.json")).text(), "asset");
  const other = setup(bindings, { assets, game: async () => new Response("live") });
  assert.equal(await (await other.data.gameResponse("dungeons.json", "https://x.test/d.json")).text(), "asset");
});

test("a 404 for the dashboard or craftables falls back to bundled assets", async () => {
  const assets: AssetStore = { fetch: async () => new Response("bundled") };
  const { data } = setup({}, { game: status(404), assets });
  assert.equal(await (await data.gameResponse("dashboard.json", "https://g.test/dashboard.json")).text(), "bundled");
  assert.equal(
    await (await data.gameResponse("craftables.0123456789ab.json", "https://g.test/c.json")).text(),
    "bundled",
  );
  assert.equal((await data.gameResponse("other.json", "https://g.test/other.json")).status, 404);
});

test("roster comes from TEST_ROSTER, else the live snapshot", async () => {
  const fixed = { members: [{ id: 1 }], last_success_at: "2026-01-01T00:00:00Z" };
  assert.equal(await setup({ TEST_ROSTER: fixed }).data.roster(), fixed);
  assert.deepEqual(await setup().data.roster(), FRESH);
});

test("roster failures are 503 with the original messages", async () => {
  await assert.rejects(setup({}, { game: status(500) }).data.roster(), failsWith(503, ROSTER_UNAVAILABLE));
  const stale = Response.json({ members: [], last_success_at: "2020-01-01T00:00:00Z" });
  await assert.rejects(setup({}, { game: async () => stale }).data.roster(), failsWith(503, ROSTER_STALE));
  await assert.rejects(
    setup({}, { game: async () => Response.json({ last_success_at: FRESH.last_success_at }) }).data.roster(),
    failsWith(503, ROSTER_STALE),
  );
});

test("dungeons are validated against the catalog and the booking party size", async () => {
  const { data } = setup({ TEST_CATALOG: CATALOG });
  await data.validateDungeon("ara-kara");
  await data.validateDungeon("raid", false);
  await assert.rejects(data.validateDungeon("raid"), failsWith(400, INVALID_DUNGEON));
  await assert.rejects(data.validateDungeon("nope", false), failsWith(400, INVALID_DUNGEON));
  await assert.rejects(data.validateDungeon(7), failsWith(400, INVALID_DUNGEON));
  await assert.rejects(data.validateDungeon("x".repeat(101), false), failsWith(400, INVALID_DUNGEON));
});

test("an unavailable catalog is 503 and a fetched catalog is validated", async () => {
  await assert.rejects(
    setup({}, { game: status(500) }).data.validateDungeon("ara-kara"),
    failsWith(503, CATALOG_UNAVAILABLE),
  );
  await setup({}, { game: async () => Response.json(CATALOG) }).data.validateDungeon("ara-kara");
});
