import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAccount } from "../../../../../tests/support/session.mjs";
import { createNodeSqliteDatabase } from "../../../platform/node/sqlite-database.ts";
import type { HttpClient } from "../../../shared/application/http-client.ts";
import { createAuctionRepository } from "../infrastructure/auction-repository.ts";
import { cleanupAuction } from "./cleanup.ts";
import { favoriteListing, setFavorite } from "./favorites.ts";
import { loadHistory, readStoredHistory } from "./history.ts";
import { loadIcon } from "./icon.ts";
import type { AuctionDeps } from "./ports.ts";
import { loadPrices } from "./prices.ts";
import { searchItems } from "./search.ts";

const NOW = new Date("2026-12-05T20:00:00Z");
const HOUSE = { house_key: 18, house_id: 110, region: "eu", house_type: "real", name: "Alliance Auction House" };
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j32UAAAAASUVORK5CYII="),
  (c) => c.charCodeAt(0),
);

interface Provider {
  calls: string[];
  headers: Record<string, string>[];
  status: number;
  retryAfter: string | null;
  price: number;
  ts: string;
  rows: boolean;
  empty: boolean;
  house: unknown;
  iconType: string;
  iconBytes: Uint8Array;
  fail: "network" | "timeout" | "json" | null;
  pointCount: number;
}

function setup() {
  const db = createNodeSqliteDatabase();
  const provider: Provider = {
    calls: [],
    headers: [],
    status: 200,
    retryAfter: null,
    price: 282,
    ts: NOW.toISOString(),
    rows: true,
    empty: false,
    house: HOUSE,
    iconType: "image/png",
    iconBytes: PNG,
    fail: null,
    pointCount: 1,
  };
  const http: HttpClient = async (url, init) => {
    if (provider.status === 200) await db.prepare("DELETE FROM auction_gate").run();
    provider.calls.push(url.replace("https://forever-ah.com", ""));
    provider.headers.push({ ...(init?.headers as Record<string, string>) });
    if (provider.fail === "network") throw new TypeError("fetch failed");
    if (provider.fail === "timeout") throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
    if (provider.status !== 200)
      return new Response("nope", {
        status: provider.status,
        headers: provider.retryAfter ? { "Retry-After": provider.retryAfter } : {},
      });
    if (provider.fail === "json") return new Response("not json");
    if (url.endsWith("/icon"))
      return new Response(provider.iconBytes, { headers: { "Content-Type": provider.iconType + "; charset=x" } });
    if (url.endsWith("/v1/houses")) return Response.json([provider.house]);
    if (url.includes("/items/search?")) {
      const query = new URL(url).searchParams.get("q");
      return Response.json(
        query === "missing"
          ? []
          : [query === "7067" ? { item_id: 7067, name: "Elemental Earth" } : { item_id: 17056, name: "Light Feather" }],
      );
    }
    if (url.includes("/market?")) {
      const ids = new URL(url).searchParams.get("ids")?.split(",").map(Number) ?? [];
      return Response.json({
        house: provider.house,
        as_of: provider.ts,
        rows: provider.rows
          ? ids
              .filter((id) => id === 17056)
              .map((id) => ({
                item: { item_id: id, name: "Light Feather" },
                current: { ts: provider.ts, min_unit: provider.price, quantity: 3420 },
              }))
          : [],
      });
    }
    if (url.includes("/history?"))
      return Response.json({
        house: provider.house,
        item: { item_id: 17056 },
        resolution: "hour",
        points: Array.from({ length: provider.pointCount }, (_, n) => ({
          ts: new Date(NOW.getTime() - n * 3_600_000).toISOString(),
          min_unit: 282 + n,
          quantity: 34,
        })),
      });
    if (url.endsWith("/auctions"))
      return Response.json({
        as_of: provider.ts,
        total_auctions: provider.empty ? 0 : 1,
        total_quantity: provider.empty ? 0 : null,
        rows: provider.empty ? [] : [{}],
      });
    return Response.json({ item_id: Number(url.split("/").at(-1)), name: "Light Feather" });
  };
  const waiting: Promise<unknown>[] = [];
  const clock = { now: NOW.getTime() };
  const deps: AuctionDeps = {
    repository: createAuctionRepository(db),
    http,
    background: { waitUntil: (task) => void waiting.push(task) },
    clock: () => clock.now,
    newLease: () => "lease-1",
  };
  const rows = async (sql: string, ...values: (string | number)[]) =>
    (
      await db
        .prepare(sql)
        .bind(...values)
        .all()
    ).results;
  return { db, provider, deps, waiting, clock, rows, close: () => db.close() };
}

const feather = { id: 17056, name: "Item #17056" };
const budget = { deadline: NOW.getTime() + 30_000 };
const later = (ms: number) => new Date(NOW.getTime() + ms);

test("a cold price lookup verifies the house, fetches the market and releases its claim", async () => {
  const s = setup();
  try {
    const [quote] = await loadPrices(s.deps, [feather], NOW, budget);
    assert.deepEqual(s.provider.calls, ["/v1/houses", "/v1/houses/18/market?ids=17056"]);
    assert.equal(s.provider.headers[0]?.Accept, "application/json");
    assert.equal(quote?.copper, 282);
    assert.equal(quote?.kind, "listed");
    assert.equal(quote?.from_cache, false);
    assert.equal(quote?.lookup_failed, false);
    assert.equal(quote?.needs_refresh, false);
    assert.equal(quote?.stale, false);
    assert.deepEqual(await s.rows("SELECT key FROM auction_cache WHERE key LIKE 'refresh:%'"), []);
    const stored = await s.rows("SELECT failed FROM auction_cache WHERE key='quote:18:17056'");
    assert.deepEqual(stored, [{ failed: 0 }]);
    const warm = await loadPrices(s.deps, [feather], NOW, budget);
    assert.equal(s.provider.calls.length, 2);
    assert.equal(warm[0]?.from_cache, true);
  } finally {
    s.close();
  }
});

test("cache-only reads never claim, fetch or write", async () => {
  const s = setup();
  try {
    const [quote] = await loadPrices(s.deps, [feather], NOW, { cacheOnly: true });
    assert.equal(s.provider.calls.length, 0);
    assert.equal(quote?.kind, "unknown");
    assert.equal(quote?.needs_refresh, true);
    assert.equal(quote?.refresh_pending, false);
    assert.deepEqual(await s.rows("SELECT key FROM auction_cache"), []);
    assert.deepEqual(await loadPrices(s.deps, [], NOW, budget), []);
  } finally {
    s.close();
  }
});

test("a reader that loses the refresh claim keeps the stored quote and reports a pending refresh", async () => {
  const s = setup();
  try {
    await s.db
      .prepare("INSERT INTO auction_cache VALUES ('refresh:quote:18:17056','{\"lease\":\"other\"}',?,0)")
      .bind(NOW.toISOString())
      .run();
    const [quote] = await loadPrices(s.deps, [feather], NOW, budget);
    assert.equal(s.provider.calls.length, 0);
    assert.equal(quote?.refresh_pending, true);
    assert.equal(quote?.from_cache, true);
    assert.deepEqual(await s.rows("SELECT json_extract(value,'$.lease') AS lease FROM auction_cache"), [
      { lease: "other" },
    ]);
  } finally {
    s.close();
  }
});

test("a wrong market never replaces a valid price and marks the lookup failed", async () => {
  const s = setup();
  try {
    await loadPrices(s.deps, [feather], NOW, budget);
    s.provider.house = { ...HOUSE, house_key: 33 };
    s.provider.price = 10;
    const [quote] = await loadPrices(s.deps, [feather], later(901_000), budget);
    assert.equal(quote?.copper, 282);
    assert.equal(quote?.lookup_failed, true);
    assert.equal(quote?.stale, true);
    const [row] = await s.rows("SELECT failed FROM auction_cache WHERE key='quote:18:17056'");
    assert.equal(row?.failed, 1);
  } finally {
    s.close();
  }
});

test("a missing row is unknown until the per-item auction endpoint confirms zero", async () => {
  const s = setup();
  try {
    s.provider.rows = false;
    const [unknown] = await loadPrices(s.deps, [feather], NOW, budget);
    assert.equal(unknown?.kind, "unknown");
    assert.equal(unknown?.lookup_failed, true);
    assert.equal(unknown?.quantity, null);
    s.provider.empty = true;
    const [empty] = await loadPrices(s.deps, [feather], later(901_000), budget);
    assert.equal(empty?.kind, "empty");
    assert.equal(empty?.quantity, 0);
    assert.equal(empty?.copper, null);
    assert.equal(empty?.observed_at, NOW.toISOString());
  } finally {
    s.close();
  }
});

test("at most three missing rows are confirmed per refresh", async () => {
  const s = setup();
  try {
    s.provider.rows = false;
    s.provider.empty = true;
    const items = [1, 2, 3, 4, 5].map((id) => ({ id, name: "Item #" + id }));
    const result = await loadPrices(s.deps, items, NOW, budget);
    assert.equal(s.provider.calls.filter((call) => call.endsWith("/auctions")).length, 3);
    assert.deepEqual(
      result.map((quote) => quote.kind),
      ["empty", "empty", "empty", "unknown", "unknown"],
    );
  } finally {
    s.close();
  }
});

test("a rate-limited provider keeps stale quotes and holds the gate for the Retry-After period", async () => {
  const s = setup();
  try {
    await loadPrices(s.deps, [feather], NOW, budget);
    s.provider.status = 429;
    s.provider.retryAfter = "120";
    const before = NOW.getTime() + 901_000;
    s.clock.now = before;
    const [quote] = await loadPrices(s.deps, [feather], later(901_000), { deadline: before + 30_000 });
    assert.equal(quote?.copper, 282);
    assert.equal(quote?.lookup_failed, true);
    assert.deepEqual(await s.rows("SELECT next_at FROM auction_gate"), [{ next_at: before + 120_000 }]);
    const [diagnostic] = await s.rows("SELECT value, failed FROM auction_cache WHERE key='diagnostic:18'");
    assert.equal(diagnostic?.failed, 1);
    assert.deepEqual(JSON.parse(String(diagnostic?.value)).reason, "http");
    assert.equal(JSON.parse(String(diagnostic?.value)).http_status, 429);
  } finally {
    s.close();
  }
});

test("Retry-After accepts seconds, HTTP dates and falls back to one minute", async () => {
  for (const [header, expected] of [
    ["0", 1_000],
    ["30", 30_000],
    ["Wed, 21 Oct 2099 07:28:00 GMT", Date.parse("Wed, 21 Oct 2099 07:28:00 GMT") - NOW.getTime()],
    ["garbage", 60_000],
    [null, 60_000],
  ] as const) {
    const s = setup();
    try {
      s.provider.status = 503;
      s.provider.retryAfter = header;
      s.provider.rows = true;
      await loadPrices(s.deps, [feather], NOW, budget);
      const [gate] = await s.rows("SELECT next_at FROM auction_gate");
      assert.equal(Number(gate?.next_at), NOW.getTime() + Math.max(1_100, expected), String(header));
    } finally {
      s.close();
    }
  }
});

test("an exhausted budget records a diagnostic and never calls the provider", async () => {
  const s = setup();
  try {
    const [quote] = await loadPrices(s.deps, [feather], NOW, { deadline: NOW.getTime() - 1 });
    assert.equal(s.provider.calls.length, 0);
    assert.equal(quote?.lookup_failed, true);
    const [row] = await s.rows("SELECT value FROM auction_cache WHERE key='diagnostic:18'");
    assert.equal(JSON.parse(String(row?.value)).reason, "budget_exhausted");
  } finally {
    s.close();
  }
});

test("network errors, timeouts and invalid JSON are classified in the diagnostic", async () => {
  for (const [fail, reason] of [
    ["network", "network"],
    ["timeout", "timeout"],
    ["json", "invalid_json"],
  ] as const) {
    const s = setup();
    try {
      s.provider.fail = fail;
      const [quote] = await loadPrices(s.deps, [feather], NOW, budget);
      assert.equal(quote?.lookup_failed, true, fail);
      const [row] = await s.rows("SELECT value FROM auction_cache WHERE key='diagnostic:18'");
      assert.equal(JSON.parse(String(row?.value)).reason, reason, fail);
      assert.equal(JSON.parse(String(row?.value)).path, "/v1/houses");
    } finally {
      s.close();
    }
  }
});

test("a busy gate fails fast without touching the provider", async () => {
  const s = setup();
  try {
    await s.db
      .prepare("INSERT INTO auction_gate VALUES (1,?)")
      .bind(Date.now() + 3_600_000)
      .run();
    const real = s.deps.http;
    let called = 0;
    const deps = { ...s.deps, http: ((...args: Parameters<HttpClient>) => (called++, real(...args))) as HttpClient };
    const [quote] = await loadPrices(deps, [feather], NOW, budget);
    assert.equal(called, 0);
    assert.equal(quote?.lookup_failed, true);
  } finally {
    s.close();
  }
});

test("search verifies the market once, filters ids and caches by lower-cased query", async () => {
  const s = setup();
  try {
    const found = await searchItems(s.deps, "Light Fea", NOW, budget);
    assert.deepEqual(found, { items: [{ id: 17056, name: "Light Feather", has_icon: false }], unavailable: false });
    assert.deepEqual(s.provider.calls, ["/v1/houses", "/v1/items/search?q=Light%20Fea"]);
    await searchItems(s.deps, "LIGHT FEA", NOW, budget);
    assert.equal(s.provider.calls.length, 2);
    const byId = await searchItems(s.deps, "7067", NOW, budget);
    assert.deepEqual(
      byId.items.map((i) => i.id),
      [7067],
    );
    const wrongId = await searchItems(s.deps, "99", NOW, budget);
    assert.deepEqual(wrongId.items, []);
    assert.equal((await searchItems(s.deps, "missing", NOW, budget)).unavailable, false);
  } finally {
    s.close();
  }
});

test("a failed search keeps the previous results and flags the outage", async () => {
  const s = setup();
  try {
    await searchItems(s.deps, "Light", NOW, budget);
    s.provider.status = 500;
    const failed = await searchItems(s.deps, "Light", later(901_000), budget);
    assert.equal(failed.unavailable, true);
    assert.equal(failed.items.length, 1);
    const [row] = await s.rows("SELECT failed FROM auction_cache WHERE key='search:light'");
    assert.equal(row?.failed, 1);
    const cached = await searchItems(s.deps, "Light", later(902_000), budget);
    assert.equal(cached.unavailable, true);
  } finally {
    s.close();
  }
});

test("cache-only search serves stored results or a known item without refreshing", async () => {
  const s = setup();
  try {
    const cold = await searchItems(s.deps, "Light", NOW, { cacheOnly: true });
    assert.deepEqual(cold, { items: [], unavailable: false, needs_refresh: true });
    await s.db
      .prepare("INSERT INTO auction_cache VALUES ('item:7067',?,?,0)")
      .bind(JSON.stringify({ id: 7067, name: "Elemental Earth", has_icon: false }), NOW.toISOString())
      .run();
    const known = await searchItems(s.deps, "7067", NOW, { cacheOnly: true });
    assert.deepEqual(known.items, [{ id: 7067, name: "Elemental Earth", has_icon: false }]);
    assert.equal(known.needs_refresh, false);
    assert.equal(s.provider.calls.length, 0);
  } finally {
    s.close();
  }
});

test("history is fetched hourly, trimmed to thirty points and then served from cache", async () => {
  const s = setup();
  try {
    s.provider.pointCount = 40;
    const view = await loadHistory(s.deps, 17056, NOW, budget);
    assert.deepEqual(s.provider.calls, ["/v1/houses", "/v1/houses/18/items/17056/history?resolution=hour"]);
    assert.equal(view.points.length, 30);
    assert.equal(view.source, "Forever AH");
    assert.equal(view.resolution, "hour");
    assert.equal(view.stale, false);
    assert.equal(view.from_cache, false);
    assert.equal(view.market, 18);
    assert.equal(view.house_id, 110);
    assert.deepEqual(
      view.points.map((p) => p.observed_at),
      [...view.points.map((p) => p.observed_at)].sort(),
    );
    const again = await loadHistory(s.deps, 17056, NOW, budget);
    assert.equal(s.provider.calls.length, 2);
    assert.equal(again.from_cache, true);
  } finally {
    s.close();
  }
});

test("a history mismatch is stale, keeps local points and seeds from a current quote", async () => {
  const s = setup();
  try {
    await loadPrices(s.deps, [feather], NOW, budget);
    s.provider.house = { ...HOUSE, house_id: 1 };
    const view = await loadHistory(s.deps, 17056, later(901_000), budget);
    assert.equal(view.stale, true);
    assert.equal(view.source, "local");
    assert.equal(view.resolution, "observation");
    assert.deepEqual(view.points, [{ observed_at: NOW.toISOString(), copper: 282, quantity: 3420 }]);
  } finally {
    s.close();
  }
});

test("stored history is served immediately and refreshed once in the background", async () => {
  const s = setup();
  try {
    assert.equal(await readStoredHistory(s.deps, 17056, NOW, false), null);
    await loadHistory(s.deps, 17056, NOW, budget);
    assert.equal(await readStoredHistory(s.deps, 17056, NOW, true), null);
    const fresh = await readStoredHistory(s.deps, 17056, NOW, false);
    assert.equal(fresh?.refresh_pending, false);
    assert.equal(fresh?.stale, false);
    assert.equal(fresh?.from_cache, true);
    const calls = s.provider.calls.length;
    const stale = await readStoredHistory(s.deps, 17056, later(901_000), false);
    assert.equal(stale?.stale, true);
    assert.equal(stale?.refresh_pending, true);
    const second = await readStoredHistory(s.deps, 17056, later(901_000), false);
    assert.equal(second?.refresh_pending, false);
    assert.equal(s.waiting.length, 1);
    await Promise.all(s.waiting);
    assert.ok(s.provider.calls.length > calls);
    assert.equal(
      Object.keys(stale ?? {}).join(),
      "item_id,market,house_id,metric,unit,source,resolution,points,stale,from_cache,refresh_pending",
    );
  } finally {
    s.close();
  }
});

test("stored history is stale right after a failed refresh even inside the failure cooldown", async () => {
  const s = setup();
  try {
    await loadHistory(s.deps, 17056, NOW, budget);
    s.provider.house = { ...HOUSE, house_id: 1 };
    const failedAt = later(901_000);
    const failed = await loadHistory(s.deps, 17056, failedAt, budget);
    assert.equal(failed.stale, true);
    const [row] = await s.rows("SELECT failed FROM auction_cache WHERE key='history:18:17056:min_unit'");
    assert.equal(row?.failed, 1);
    const inside = later(901_000 + 30_000);
    const view = await readStoredHistory(s.deps, 17056, inside, false);
    assert.equal(view?.from_cache, true);
    assert.equal(view?.stale, true);
    assert.equal(view?.refresh_pending, true);
    assert.equal(s.waiting.length, 1);
  } finally {
    s.close();
  }
});

test("stored history is not stale while the last refresh succeeded and is still fresh", async () => {
  const s = setup();
  try {
    await loadHistory(s.deps, 17056, NOW, budget);
    const [row] = await s.rows("SELECT failed FROM auction_cache WHERE key='history:18:17056:min_unit'");
    assert.equal(row?.failed, 0);
    const view = await readStoredHistory(s.deps, 17056, later(30_000), false);
    assert.equal(view?.stale, false);
    assert.equal(view?.refresh_pending, false);
    assert.equal(s.waiting.length, 0);
  } finally {
    s.close();
  }
});

test("without a background task context stale history is served without a refresh claim", async () => {
  const s = setup();
  try {
    await loadHistory(s.deps, 17056, NOW, budget);
    const deps = { ...s.deps, background: undefined };
    const stale = await readStoredHistory(deps, 17056, later(901_000), false);
    assert.equal(stale?.refresh_pending, false);
    assert.deepEqual(await s.rows("SELECT key FROM auction_cache WHERE key='refresh:history:17056'"), []);
  } finally {
    s.close();
  }
});

test("icons are fetched as binary, cached for a week and replayed byte for byte", async () => {
  const s = setup();
  try {
    const icon = await loadIcon(s.deps, 17056, NOW, budget);
    assert.equal(icon.kind, "image");
    assert.equal(icon.kind === "image" && icon.type, "image/png");
    assert.deepEqual(icon.kind === "image" && [...icon.bytes], [...PNG]);
    assert.equal(s.provider.headers[0]?.Accept, "image/jpeg,image/png,image/webp");
    await loadIcon(s.deps, 17056, later(6 * 86_400_000), budget);
    assert.equal(s.provider.calls.length, 1);
    await loadIcon(s.deps, 17056, later(7 * 86_400_000 + 1000), budget);
    assert.equal(s.provider.calls.length, 2);
  } finally {
    s.close();
  }
});

test("a bad, oversized or failing icon is cached as unavailable for one minute", async () => {
  const cases: [string, (p: Provider) => void][] = [
    ["wrong type", (p) => void (p.iconType = "text/html")],
    ["oversized", (p) => void (p.iconBytes = new Uint8Array(65_537))],
    ["http error", (p) => void (p.status = 500)],
  ];
  for (const [name, arrange] of cases) {
    const s = setup();
    try {
      arrange(s.provider);
      assert.deepEqual(await loadIcon(s.deps, 17056, NOW, budget), { kind: "unavailable" }, name);
      const [row] = await s.rows("SELECT value, failed FROM auction_cache WHERE key='icon:17056'");
      assert.deepEqual(row, { value: '{"unavailable":true}', failed: 1 }, name);
      const calls = s.provider.calls.length;
      await loadIcon(s.deps, 17056, later(59_000), budget);
      assert.equal(s.provider.calls.length, calls, name);
      s.clock.now = NOW.getTime() + 61_000;
      await loadIcon(s.deps, 17056, later(61_000), { deadline: s.clock.now + 30_000 });
      assert.equal(s.provider.calls.length, calls + 1, name);
    } finally {
      s.close();
    }
  }
});

test("a binary 503 without Retry-After does not hold the gate", async () => {
  const s = setup();
  try {
    s.provider.status = 503;
    await loadIcon(s.deps, 17056, NOW, budget);
    assert.deepEqual(await s.rows("SELECT next_at FROM auction_gate"), [{ next_at: NOW.getTime() + 1_100 }]);
    s.provider.retryAfter = "90";
    s.clock.now = NOW.getTime() + 61_000;
    await loadIcon(s.deps, 17056, later(61_000), { deadline: s.clock.now + 30_000 });
    assert.deepEqual(await s.rows("SELECT next_at FROM auction_gate"), [{ next_at: s.clock.now + 90_000 }]);
  } finally {
    s.close();
  }
});

test("favorites are per account, capped at thirty and idempotent to remove", async () => {
  const s = setup();
  try {
    const user = await seedAccount(s.db, { id: "u", characterIds: ["c"], now: NOW });
    const other = await seedAccount(s.db, { id: "v", characterIds: ["d"], now: NOW });
    assert.deepEqual(await setFavorite(s.deps, user.accountId, 17056, true, NOW, budget), [17056]);
    assert.deepEqual(await setFavorite(s.deps, user.accountId, 17056, true, NOW, budget), [17056]);
    assert.deepEqual(await s.deps.repository.favoriteIds(other.accountId), []);
    const listing = await favoriteListing(s.deps, [17056, 5]);
    assert.deepEqual(listing, [
      { id: 17056, name: "Light Feather", has_icon: false },
      { id: 5, name: "Item #5" },
    ]);
    assert.deepEqual(await favoriteListing(s.deps, []), []);
    for (let id = 1; id <= 29; id++)
      await s.db
        .prepare("INSERT INTO auction_favorites VALUES (?,?,?)")
        .bind(user.accountId, 100 + id, new Date(NOW.getTime() + id).toISOString())
        .run();
    await assert.rejects(setFavorite(s.deps, user.accountId, 7067, true, NOW, budget), {
      status: 409,
      message: "Puoi salvare fino a 30 preferiti.",
    });
    assert.equal((await s.deps.repository.favoriteIds(user.accountId)).length, 30);
    for (let i = 0; i < 2; i++)
      assert.equal((await setFavorite(s.deps, user.accountId, 17056, false, NOW, budget)).includes(17056), false);
  } finally {
    s.close();
  }
});

test("saving an item the provider does not know returns 404 and stores nothing", async () => {
  const s = setup();
  try {
    const user = await seedAccount(s.db, { id: "u", characterIds: ["c"], now: NOW });
    const real = s.deps.http;
    const deps = {
      ...s.deps,
      http: (async (url, init) =>
        url.includes("/v1/items/") ? Response.json({ item_id: 999, name: "Other" }) : real(url, init)) as HttpClient,
    };
    await assert.rejects(setFavorite(deps, user.accountId, 17056, true, NOW, budget), {
      status: 404,
      message: "Oggetto non trovato.",
    });
    assert.deepEqual(await s.deps.repository.favoriteIds(user.accountId), []);
    assert.deepEqual(await s.rows("SELECT key FROM auction_cache WHERE key LIKE 'item:%'"), []);
  } finally {
    s.close();
  }
});

test("cleanup drops month-old cache rows and orphaned history but keeps favourite item names", async () => {
  const s = setup();
  try {
    const user = await seedAccount(s.db, { id: "u", characterIds: ["c"], now: NOW });
    const old = new Date(NOW.getTime() - 31 * 86_400_000).toISOString();
    const recent = new Date(NOW.getTime() - 29 * 86_400_000).toISOString();
    await s.db.batch([
      s.db.prepare("INSERT INTO auction_cache VALUES ('item:1','{}',?,0)").bind(old),
      s.db.prepare("INSERT INTO auction_cache VALUES ('item:2','{}',?,0)").bind(old),
      s.db.prepare("INSERT INTO auction_cache VALUES ('item:3','{}',?,0)").bind(recent),
      s.db.prepare("INSERT INTO auction_favorites VALUES (?,2,?)").bind(user.accountId, old),
      s.db.prepare("INSERT INTO auction_cache VALUES ('history:18:5:min_unit','{}',?,0)").bind(recent),
      s.db.prepare("INSERT INTO auction_cache VALUES ('history:18:6:min_unit','{}',?,0)").bind(old),
      s.db.prepare("INSERT INTO auction_history_points VALUES (5,?,10,1)").bind(recent),
      s.db.prepare("INSERT INTO auction_history_points VALUES (6,?,10,1)").bind(recent),
      s.db.prepare("INSERT INTO auction_history_points VALUES (7,?,10,1)").bind(recent),
    ]);
    await cleanupAuction(s.deps, NOW);
    assert.deepEqual(
      (await s.rows("SELECT key FROM auction_cache ORDER BY key")).map((r) => r.key),
      ["history:18:5:min_unit", "item:2", "item:3"],
    );
    assert.deepEqual(
      (await s.rows("SELECT item_id FROM auction_history_points")).map((r) => r.item_id),
      [5],
    );
  } finally {
    s.close();
  }
});
