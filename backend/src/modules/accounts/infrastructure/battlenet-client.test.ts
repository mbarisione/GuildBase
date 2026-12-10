import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpRequestInit } from "../../../shared/application/http-client.ts";
import { BattleNetError } from "../domain/battlenet-error.ts";
import { createBattleNetClient } from "./battlenet-client.ts";

const config = { BLIZZARD_CLIENT_ID: "id", BLIZZARD_CLIENT_SECRET: "secret" };

function recorder(response: () => Response | Promise<Response>) {
  const calls: { url: string; init: HttpRequestInit | undefined }[] = [];
  return {
    calls,
    http: async (url: string, init?: HttpRequestInit) => {
      calls.push({ url, init });
      return response();
    },
  };
}

test("the token request is a form post with basic credentials, no redirects and a timeout", async () => {
  const { calls, http } = recorder(() => new Response("{}"));
  await createBattleNetClient(http, config).exchangeToken({ grant_type: "authorization_code", code: "c d" });
  const call = calls[0];
  assert.equal(call?.url, "https://oauth.battle.net/token");
  assert.equal(call?.init?.method, "POST");
  assert.equal(call?.init?.redirect, "manual");
  assert.ok(call?.init?.signal instanceof AbortSignal);
  assert.deepEqual(call?.init?.headers, {
    Authorization: "Basic " + btoa("id:secret"),
    "Content-Type": "application/x-www-form-urlencoded",
  });
  assert.equal(call?.init?.body, "grant_type=authorization_code&code=c+d");
});

test("identity and profile requests send the bearer token to their fixed endpoints", async () => {
  const { calls, http } = recorder(() => new Response("{}"));
  const client = createBattleNetClient(http, config);
  await client.fetchUserInfo("tok");
  await client.fetchProfile("tok");
  assert.deepEqual(
    calls.map((call) => [call.url, call.init?.headers, call.init?.redirect]),
    [
      ["https://oauth.battle.net/userinfo", { Authorization: "Bearer tok" }, "manual"],
      [
        "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US",
        { Authorization: "Bearer tok", Accept: "application/json" },
        "manual",
      ],
    ],
  );
});

test("a network failure is a 503 that records only the exception class", async () => {
  for (const [name, expected] of [
    ["TypeError", "TypeError"],
    ["TimeoutError", "TimeoutError"],
    ["AbortError", "AbortError"],
    ["RangeError", "Error"],
  ] as const) {
    const client = createBattleNetClient(
      recorder(() => {
        throw Object.assign(new Error("secret detail"), { name });
      }).http,
      config,
    );
    await assert.rejects(
      () => client.fetchProfile("tok"),
      (error: unknown) =>
        error instanceof BattleNetError &&
        error.status === 503 &&
        error.message === "Battle.net non è raggiungibile. Riprova tra poco." &&
        error.reason === "provider_network" &&
        error.exceptionType === expected,
    );
  }
  const thrown = createBattleNetClient(recorder(() => Promise.reject("plain")).http, config);
  await assert.rejects(
    () => thrown.fetchUserInfo("tok"),
    (error: unknown) => error instanceof BattleNetError && error.exceptionType === "Error",
  );
});
