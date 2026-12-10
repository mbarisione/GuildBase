import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError } from "../domain/app-error.ts";
import { readJsonObject } from "./body.ts";
import { decideOrigin, parseAllowedOrigins } from "./cors.ts";
import { mainErrorResponse } from "./errors.ts";
import { json } from "./json.ts";
import { createRouteTable, route, stripTrailingSlash } from "./routes.ts";

const CTX = { now: new Date(0), cors: {} };

test("json sets the exact legacy headers", async () => {
  const response = json({ ok: true }, 201, { "X-Extra": "1" });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("X-Extra"), "1");
  assert.equal(await response.text(), '{"ok":true}');
});

test("the main error envelope falls back to the generic unavailable text", async () => {
  assert.deepEqual(await mainErrorResponse(new Error("x")).json(), {
    error: "Servizio condiviso temporaneamente non disponibile.",
  });
  assert.equal(mainErrorResponse(Object.assign(new Error("no"), { status: 0 })).status, 503);
});

test("readJsonObject enforces size and shape with the caller's errors", async () => {
  const policy = { maxChars: 10, tooLarge: new AppError(413, "grande"), invalid: new AppError(400, "invalido") };
  const read = (body: string) => readJsonObject(new Request("https://x.test", { method: "POST", body }), policy);
  assert.deepEqual(await read('{"a":1}'), { a: 1 });
  await assert.rejects(read('{"a":"123456789"}'), policy.tooLarge);
  await assert.rejects(read("[1]"), policy.invalid);
  await assert.rejects(read("null"), policy.invalid);
  await assert.rejects(read("{oops"), policy.invalid);
});

test("origin decisions follow the allow-list and same-origin rule", () => {
  const allowed = parseAllowedOrigins(" https://a.test , https://b.test");
  assert.deepEqual(allowed, ["https://a.test", "https://b.test"]);
  assert.deepEqual(parseAllowedOrigins(undefined), ["https://mbarisione.github.io"]);
  const at = (origin: string | null) =>
    decideOrigin(new Request("https://api.test/x", origin ? { headers: { Origin: origin } } : {}), allowed);
  assert.equal(at(null).rejected, false);
  assert.deepEqual(at(null).cors, {});
  assert.equal(at("https://b.test").cors["Access-Control-Allow-Origin"], "https://b.test");
  assert.equal(at("https://api.test").rejected, false);
  assert.equal(at("https://evil.test").rejected, true);
  assert.deepEqual(at("https://evil.test").cors, {});
});

test("route tables match method and path, and return null otherwise", async () => {
  const table = createRouteTable(
    [
      route("GET", "/a", () => new Response("a")),
      route("POST", /^\/item\/(\w+)$/, (_request, _ctx, match) => new Response(match?.[1])),
      route("*", "/any", () => new Response("any")),
    ],
    { pathname: stripTrailingSlash },
  );
  const call = (method: string, path: string) => table(new Request("https://x.test" + path, { method }), CTX);
  assert.equal(await (await call("GET", "/a"))?.text(), "a");
  assert.equal(await (await call("GET", "/a/"))?.text(), "a");
  assert.equal(await (await call("POST", "/item/42"))?.text(), "42");
  assert.equal(await (await call("DELETE", "/any"))?.text(), "any");
  assert.equal(await call("POST", "/a"), null);
  assert.equal(await call("GET", "/missing"), null);
});
