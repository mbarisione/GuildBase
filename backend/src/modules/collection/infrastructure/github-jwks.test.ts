import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpClient } from "../../../shared/application/http-client.ts";
import { createCachedJwks } from "./github-jwks.ts";

function setup(
  respond: () => Response | Promise<Response> = () => Response.json({ keys: [{ kid: "a", kty: "RSA" }] }),
) {
  const clock = { at: 1_000_000 };
  const urls: string[] = [];
  const http: HttpClient = async (url) => {
    urls.push(url);
    return respond();
  };
  return { jwks: createCachedJwks({ http, now: () => clock.at }), clock, urls };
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
