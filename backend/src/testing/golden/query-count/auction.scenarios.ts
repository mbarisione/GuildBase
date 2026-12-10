import type { HttpClient } from "../../../shared/application/http-client.ts";
import type { SqlDatabase } from "../../../shared/application/sql.ts";
import { fixture, NOW, type Handle, type ScenarioSet } from "../query-scenarios.ts";

const HOUSE = { house_key: 18, house_id: 110, region: "eu", house_type: "real", name: "Alliance Auction House" };
const ICON = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j32UAAAAASUVORK5CYII="),
  (character) => character.charCodeAt(0),
);

const auctionEnv = (inner: SqlDatabase) => {
  const provider: HttpClient = async (url) => {
    await inner.prepare("DELETE FROM auction_gate").run();
    const ts = NOW.toISOString();
    if (url.endsWith("/icon")) return new Response(ICON, { headers: { "Content-Type": "image/png" } });
    if (url.endsWith("/v1/houses")) return Response.json([HOUSE]);
    if (url.includes("/items/search?")) {
      const query = new URL(url).searchParams.get("q");
      return Response.json(
        query === "missing"
          ? []
          : [query === "7067" ? { item_id: 7067, name: "Elemental Earth" } : { item_id: 17056, name: "Light Feather" }],
      );
    }
    if (url.includes("/market?"))
      return Response.json({
        house: HOUSE,
        as_of: ts,
        rows: [{ item: { item_id: 17056, name: "Light Feather" }, current: { ts, min_unit: 282, quantity: 3420 } }],
      });
    if (url.includes("/history?"))
      return Response.json({
        house: HOUSE,
        item: { item_id: 17056 },
        resolution: "hour",
        points: [{ ts, min_unit: 282, quantity: 34 }],
      });
    if (url.endsWith("/auctions"))
      return Response.json({ as_of: ts, total_auctions: 1, total_quantity: null, rows: [{}] });
    return Response.json({ item_id: 17056, name: "Light Feather" });
  };
  return { TEST_AUCTION_FETCH: provider, TEST_ROSTER: { members: [{ id: "101" }, { id: "102" }] } };
};

const USERS = { a: { characters: ["101"] }, b: { characters: ["102"] }, guest: { characters: [] } };

async function auctionRoutes(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle, { env: auctionEnv, users: USERS });
  await call("GET /auction/search signed out", "GET", "/auction/search?q=Light");
  await call("GET /auction/search cold", "GET", "/auction/search?q=Light%20Fea", { user: users.a });
  await call("GET /auction/search warm", "GET", "/auction/search?q=Light%20Fea", { user: users.b });
  await call("GET /auction/search by id", "GET", "/auction/search?q=7067", { user: users.a });
  await call("GET /auction/search no match", "GET", "/auction/search?q=missing", { user: users.a });
  await call("GET /auction/search cached only", "GET", "/auction/search?q=Light&cached=1", { user: users.a });
  await call("GET /auction/quotes", "GET", "/auction/quotes?ids=17056", { user: users.a });
  await call("GET /auction/favorites empty", "GET", "/auction/favorites", { user: users.a });
  await call("POST /auction/favorites save", "POST", "/auction/favorites", {
    user: users.a,
    body: { item_id: 17056, saved: true },
  });
  await call("GET /auction/favorites", "GET", "/auction/favorites", { user: users.a });
  await call("POST /auction/favorites remove", "POST", "/auction/favorites", {
    user: users.a,
    body: { item_id: 17056, saved: false },
  });
  await call("GET /auction/history cold", "GET", "/auction/history/17056", { user: users.a });
  await call("GET /auction/history stored", "GET", "/auction/history/17056", { user: users.b });
  await call("GET /auction/icon", "GET", "/auction/icon/17056", { user: users.a });
  await call("GET /auction/icon signed out", "GET", "/auction/icon/17056");
  await call("GET /auction/watches", "GET", "/auction/watches", { user: users.a });
  close();
  return steps;
}

async function auctionRejected(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle, { env: auctionEnv, users: USERS });
  await call("GET /auction/search foreign origin", "GET", "/auction/search?q=Light", {
    headers: { Origin: "https://mbarisione.github.io", Cookie: users.a?.cookie ?? "" },
  });
  await call("GET /auction/search not a member", "GET", "/auction/search?q=Light", { user: users.guest });
  await call("GET /auction/search too short", "GET", "/auction/search?q=a", { user: users.a });
  await call("GET /auction/quotes invalid ids", "GET", "/auction/quotes?ids=0", { user: users.a });
  await call("GET /auction/history invalid id", "GET", "/auction/history/0", { user: users.a });
  await call("GET /auction/icon invalid id", "GET", "/auction/icon/0", { user: users.a });
  await call("POST /auction/favorites invalid", "POST", "/auction/favorites", {
    user: users.a,
    body: { item_id: "x", saved: true },
  });
  await call("POST /auction/favorites invalid json", "POST", "/auction/favorites", { user: users.a, raw: "{" });
  await call("POST /auction/favorites oversized", "POST", "/auction/favorites", {
    user: users.a,
    raw: JSON.stringify({ pad: "x".repeat(1100) }),
  });
  await call("POST /auction/favorites without csrf", "POST", "/auction/favorites", {
    headers: { Origin: "https://fixture.invalid", Cookie: users.a?.cookie ?? "" },
    body: { item_id: 17056, saved: true },
  });
  await call("PUT /auction/favorites", "PUT", "/auction/favorites", { user: users.a, body: {} });
  await call("GET /auction/nope", "GET", "/auction/nope", { user: users.a });
  await call("POST /auction/watches", "POST", "/auction/watches", { user: users.a, body: {} });
  close();
  return steps;
}

export const scenarios: ScenarioSet = { "auction-routes": auctionRoutes, "auction-rejected": auctionRejected };
