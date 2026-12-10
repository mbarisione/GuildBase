import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAccount } from "../../../../../tests/support/session.mjs";
import { createNodeSqliteDatabase } from "../../../platform/node/sqlite-database.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { recordingDatabase } from "../../../testing/recording-database.ts";
import type { AccountActor } from "../../accounts/application/public.ts";
import type { AuctionDeps } from "../application/ports.ts";
import { createAuctionRepository } from "../infrastructure/auction-repository.ts";
import { createAuctionRouter, type AuctionRouterDeps } from "./router.ts";

const NOW = new Date("2026-12-05T20:00:00Z");
const HOST = "https://guildbase.test";

async function setup(options: { owned?: string[]; reject?: AppError } = {}) {
  const inner = createNodeSqliteDatabase();
  const db = recordingDatabase(inner);
  const user = await seedAccount(inner, { id: "u", characterIds: ["c"], now: NOW });
  const calls: string[] = [];
  const upstream: string[] = [];
  const actor = { account_id: user.accountId } as AccountActor;
  const accounts: AuctionRouterDeps["accounts"] = {
    authorize: async () => {
      calls.push("authorize");
      if (options.reject) throw options.reject;
      return actor;
    },
    refreshOwnership: async () => void calls.push("refreshOwnership"),
    owned: async () => (calls.push("owned"), options.owned ?? ["c"]),
  };
  const auction: AuctionDeps = {
    repository: createAuctionRepository(db),
    http: async (url) => {
      upstream.push(url);
      return new Response("down", { status: 500 });
    },
    background: undefined,
    clock: () => NOW.getTime(),
    newLease: () => "lease",
  };
  const router = createAuctionRouter({ accounts, auction });
  const send = (path: string, init: RequestInit = {}) => router(new Request(HOST + path, init), { now: NOW, cors: {} });
  return { send, db, calls, upstream, close: () => inner.close() };
}

test("requests outside /auction/ are not handled and cost nothing", async () => {
  const s = await setup();
  try {
    for (const path of ["/agenda", "/auction", "/auctions/x", "/account/me"])
      assert.equal(await s.send(path), null, path);
    assert.deepEqual(s.calls, []);
    assert.equal(s.db.queries.length, 0);
  } finally {
    s.close();
  }
});

test("a foreign origin is refused before authentication", async () => {
  const s = await setup();
  try {
    await assert.rejects(s.send("/auction/search?q=Light", { headers: { Origin: "https://mbarisione.github.io" } }), {
      status: 403,
      message: "Apri Asta sul dominio personale MAGAZ.",
    });
    assert.deepEqual(s.calls, []);
    assert.ok(await s.send("/auction/favorites", { headers: { Origin: HOST } }));
  } finally {
    s.close();
  }
});

test("authentication errors pass through and non-members are refused after the ownership refresh", async () => {
  const rejected = await setup({ reject: new AppError(401, "Accedi.") });
  try {
    await assert.rejects(rejected.send("/auction/favorites"), { status: 401, message: "Accedi." });
    assert.deepEqual(rejected.calls, ["authorize"]);
  } finally {
    rejected.close();
  }
  const guest = await setup({ owned: [] });
  try {
    await assert.rejects(guest.send("/auction/favorites"), {
      status: 403,
      message: "Asta richiede un personaggio verificato del roster della gilda.",
    });
    assert.deepEqual(guest.calls, ["authorize", "refreshOwnership", "owned"]);
    assert.equal(guest.db.queries.length, 0);
  } finally {
    guest.close();
  }
});

test("the retired watches endpoint answers 410 for every method before any query", async () => {
  const s = await setup();
  try {
    for (const method of ["GET", "POST", "DELETE"])
      await assert.rejects(s.send("/auction/watches", { method }), {
        status: 410,
        message: "Gli avvisi prezzo sono stati ritirati.",
      });
    assert.equal(s.db.queries.length, 0);
  } finally {
    s.close();
  }
});

test("other methods are refused with 405 before any query and unknown operations with 404 after one", async () => {
  const s = await setup();
  try {
    for (const [method, path] of [
      ["PUT", "/auction/favorites"],
      ["POST", "/auction/search"],
      ["DELETE", "/auction/history/5"],
      ["POST", "/auction/quotes"],
    ] as const)
      await assert.rejects(s.send(path, { method }), { status: 405, message: "Metodo non supportato." }, path);
    assert.equal(s.db.queries.length, 0);
    await assert.rejects(s.send("/auction/nope"), { status: 404, message: "Operazione asta non trovata." });
    await assert.rejects(s.send("/auction/history/abc"), { status: 404 });
    assert.equal(s.db.queries.length, 2);
  } finally {
    s.close();
  }
});

test("item ids in paths and query strings are validated before any query", async () => {
  const s = await setup();
  try {
    for (const path of [
      "/auction/history/0",
      "/auction/icon/0",
      "/auction/history/99999999999",
      "/auction/icon/2147483648",
    ])
      await assert.rejects(s.send(path), { status: 400, message: "ID oggetto non valido." }, path);
    for (const path of ["/auction/quotes", "/auction/quotes?ids=0", "/auction/quotes?ids=1,x"])
      await assert.rejects(s.send(path), { status: 400, message: "Elenco materiali non valido." }, path);
    assert.equal(s.db.queries.length, 0);
    assert.equal(s.upstream.length, 0);
  } finally {
    s.close();
  }
});

test("JSON replies carry the main envelope headers without CORS", async () => {
  const s = await setup();
  try {
    const response = await s.send("/auction/favorites");
    assert.equal(response?.status, 200);
    assert.equal(response?.headers.get("Content-Type"), "application/json; charset=utf-8");
    assert.equal(response?.headers.get("Cache-Control"), "no-store");
    assert.equal(response?.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(response?.headers.get("Access-Control-Allow-Origin"), null);
    assert.deepEqual(await response?.json(), {
      refresh_needed: false,
      market: { provider: "Forever AH", label: "Forever · Europa · PvP · Alliance", house_id: 110, house_key: 18 },
      favorite_ids: [],
      items: [],
      search_unavailable: false,
    });
  } finally {
    s.close();
  }
});

test("a cache-only search never reaches the provider and asks for a refresh", async () => {
  const s = await setup();
  try {
    const response = await s.send("/auction/search?q=Light&cached=1");
    const body = (await response?.json()) as { refresh_needed: boolean; items: unknown[] };
    assert.equal(body.refresh_needed, true);
    assert.deepEqual(body.items, []);
    assert.equal(s.upstream.length, 0);
    await assert.rejects(s.send("/auction/search?q=a"), { status: 400 });
  } finally {
    s.close();
  }
});

test("a failing icon answers 204 without caching in the browser", async () => {
  const s = await setup();
  try {
    const response = await s.send("/auction/icon/17056");
    assert.equal(response?.status, 204);
    assert.equal(response?.headers.get("Cache-Control"), "no-store");
    assert.equal(await response?.text(), "");
  } finally {
    s.close();
  }
});

test("saving a favorite whose item is unavailable upstream fails without writing", async () => {
  const s = await setup();
  try {
    const request = (body: string) => s.send("/auction/favorites", { method: "POST", body });
    await assert.rejects(request("{"), { status: 400, message: "Richiesta non valida." });
    await assert.rejects(request('{"item_id":1,"saved":"x"}'), { status: 400, message: "Scegli un oggetto valido." });
    await assert.rejects(request('{"item_id":17056,"saved":true}'), { message: "provider_http_500" });
    const removed = await request('{"item_id":17056,"saved":false}');
    assert.deepEqual(await removed?.json(), { favorite_ids: [] });
  } finally {
    s.close();
  }
});
