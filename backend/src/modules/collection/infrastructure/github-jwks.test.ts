import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpClient, HttpRequestInit } from "../../../shared/application/http-client.ts";
import { createCachedJwks } from "./github-jwks.ts";

function setup(
  respond: () => Response | Promise<Response> = () => Response.json({ keys: [{ kid: "a", kty: "RSA" }] }),
) {
  const clock = { at: 1_000_000 };
  const urls: string[] = [];
  const inits: (HttpRequestInit | undefined)[] = [];
  const http: HttpClient = async (url, init) => {
    urls.push(url);
    inits.push(init);
    return respond();
  };
  return { jwks: createCachedJwks({ http, now: () => clock.at }), clock, urls, inits };
}

test("keys come from the GitHub JWKS endpoint and are cached for an hour", async () => {
  const { jwks, clock, urls } = setup();
  assert.deepEqual(await jwks.keys("a"), [{ kid: "a", kty: "RSA" }]);
  clock.at += 3_600_000;
  await jwks.keys("a");
  assert.deepEqual(urls, ["https://token.actions.githubusercontent.com/.well-known/jwks"]);
  clock.at += 1;
  await jwks.keys("a");
  assert.equal(urls.length, 2);
});

test("an unknown kid refreshes the cache even inside the hour", async () => {
  const { jwks, urls } = setup();
  await jwks.keys("a");
  await jwks.keys("rotated");
  await jwks.keys("rotated");
  assert.equal(urls.length, 3);
});

test("a failed or malformed response throws and is not cached", async () => {
  let response: Response = new Response("down", { status: 500 });
  const { jwks, urls } = setup(() => response);
  await assert.rejects(jwks.keys("a"));
  response = Response.json({ keys: "nope" });
  await assert.rejects(jwks.keys("a"));
  response = Response.json({ keys: [{ kid: "a", kty: "RSA" }] });
  assert.deepEqual(await jwks.keys("a"), [{ kid: "a", kty: "RSA" }]);
  assert.equal(urls.length, 3);
});

test("a network failure surfaces to the caller and the previous keys are kept", async () => {
  let fail = false;
  const { jwks, clock } = setup(() => {
    if (fail) throw new Error("offline");
    return Response.json({ keys: [{ kid: "a", kty: "RSA" }] });
  });
  await jwks.keys("a");
  fail = true;
  clock.at += 3_600_001;
  await assert.rejects(jwks.keys("a"));
  fail = false;
  assert.deepEqual(await jwks.keys("a"), [{ kid: "a", kty: "RSA" }]);
});

test("the fetch targets the GitHub JWKS URL with a ten second abort signal and Workers edge caching", async () => {
  const timeouts: number[] = [];
  const original = AbortSignal.timeout;
  AbortSignal.timeout = (milliseconds: number) => {
    timeouts.push(milliseconds);
    return original.call(AbortSignal, milliseconds);
  };
  try {
    const { jwks, urls, inits } = setup();
    await jwks.keys("a");
    assert.deepEqual(urls, ["https://token.actions.githubusercontent.com/.well-known/jwks"]);
    assert.deepEqual(timeouts, [10_000]);
    assert.ok(inits[0]?.signal instanceof AbortSignal);
    assert.deepEqual(inits[0]?.cf, { cacheTtl: 3600 });
    assert.deepEqual(Object.keys(inits[0] ?? {}).sort(), ["cf", "signal"]);
  } finally {
    AbortSignal.timeout = original;
  }
});

test("the exported production source fetches through the global fetch with the same options", async () => {
  const { githubJwks } = await import("./github-jwks.ts");
  const original = globalThis.fetch;
  const seen: { url: string; init: HttpRequestInit | undefined }[] = [];
  globalThis.fetch = (async (url: string, init?: HttpRequestInit) => {
    seen.push({ url, init });
    return Response.json({ keys: [{ kid: "prod", kty: "RSA" }] });
  }) as typeof fetch;
  try {
    assert.deepEqual(await githubJwks.keys("prod"), [{ kid: "prod", kty: "RSA" }]);
    assert.equal(seen[0]?.url, "https://token.actions.githubusercontent.com/.well-known/jwks");
    assert.deepEqual(seen[0]?.init?.cf, { cacheTtl: 3600 });
    assert.ok(seen[0]?.init?.signal instanceof AbortSignal);
    await githubJwks.keys("prod");
    assert.equal(seen.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});
