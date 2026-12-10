import assert from "node:assert/strict";
import { test } from "node:test";
import { BattleNetError } from "./battlenet-error.ts";
import {
  authorizeUrl,
  callbackRoute,
  describeFailure,
  displayName,
  entryRoute,
  failureOutcome,
  isBattleNetConfigured,
  normalizeTokenResponse,
  proposalDestination,
} from "./oauth.ts";

const KEY = "ab".repeat(32);

test("Battle.net is configured only with an id, a secret and a 64 character lowercase hex key", () => {
  const ready = { BLIZZARD_CLIENT_ID: "id", BLIZZARD_CLIENT_SECRET: "secret", BNET_TOKEN_KEY: KEY };
  assert.equal(isBattleNetConfigured(ready), true);
  assert.equal(isBattleNetConfigured({ ...ready, BLIZZARD_CLIENT_ID: "" }), false);
  assert.equal(isBattleNetConfigured({ ...ready, BLIZZARD_CLIENT_SECRET: undefined }), false);
  assert.equal(isBattleNetConfigured({ ...ready, BNET_TOKEN_KEY: "AB".repeat(32) }), false);
  assert.equal(isBattleNetConfigured({ ...ready, BNET_TOKEN_KEY: "ab".repeat(31) }), false);
  assert.equal(isBattleNetConfigured({}), false);
});

test("a proposal destination is a 32 to 36 character id and never an arbitrary redirect", () => {
  const base = "https://guildbase.test/auth/login";
  assert.equal(proposalDestination(`${base}?proposal=${"a".repeat(32)}`), "a".repeat(32));
  assert.equal(
    proposalDestination(`${base}?proposal=${"0123456789abcdef-".repeat(2).slice(0, 36)}`),
    "0123456789abcdef-0123456789abcdef-",
  );
  assert.equal(proposalDestination(`${base}?proposal=${"a".repeat(31)}`), null);
  assert.equal(proposalDestination(`${base}?proposal=${"a".repeat(37)}`), null);
  assert.equal(proposalDestination(`${base}?proposal=https://evil.example/`), null);
  assert.equal(proposalDestination(`${base}?proposal=${"A".repeat(32)}`), null);
  assert.equal(proposalDestination(base), null);
});

test("the authorization URL carries the exact parameters in a fixed order and never the secret", () => {
  const url = new URL(authorizeUrl("client", "https://guildbase.test/auth/battlenet/callback", "state"));
  assert.equal(url.origin + url.pathname, "https://oauth.battle.net/authorize");
  assert.deepEqual([...url.searchParams.keys()], ["client_id", "redirect_uri", "response_type", "scope", "state"]);
  assert.equal(url.searchParams.get("scope"), "openid wow.profile");
  assert.equal(url.searchParams.get("response_type"), "code");
});

test("callback and entry fragments follow the destination and the outcome", () => {
  const destination = "d".repeat(32);
  assert.equal(callbackRoute("ok", destination), "calendar?proposal=" + destination);
  assert.equal(callbackRoute("ok", null), "account?login=ok");
  assert.equal(callbackRoute("denied", destination), "account?login=denied&proposal=" + destination);
  assert.equal(callbackRoute("invalid_state", null), "account?login=invalid_state");
  assert.equal(entryRoute(destination), "calendar?proposal=" + destination);
  assert.equal(entryRoute(null), "home");
});

test("the display name is the BattleTag without its number, capped at 30 characters", () => {
  assert.equal(displayName("Sam#1234"), "Sam");
  assert.equal(displayName("x".repeat(40) + "#1"), "x".repeat(30));
  assert.equal(displayName("#1234"), "");
  assert.equal(displayName(undefined), "Giocatore");
  assert.equal(displayName(42), "Giocatore");
});

test("a token response needs a string access token and no error; the lifetime falls back to five minutes", () => {
  assert.deepEqual(normalizeTokenResponse({ access_token: "a", expires_in: 3600 }, 200), {
    access_token: "a",
    expires_in: 3600,
  });
  assert.equal(normalizeTokenResponse({ access_token: "a" }, 200).expires_in, 300);
  assert.equal(normalizeTokenResponse({ access_token: "a", expires_in: "soon" }, 200).expires_in, 300);
  assert.equal(normalizeTokenResponse({ access_token: "a", expires_in: -5 }, 200).expires_in, 300);
  assert.equal(normalizeTokenResponse({ access_token: "a", expires_in: "120" }, 200).expires_in, 120);
  assert.equal(
    normalizeTokenResponse({ access_token: "a", refresh_token: "r", scope: "openid" }, 200).ownership_scope_missing,
    true,
  );
  assert.equal(
    normalizeTokenResponse({ access_token: "a", scope: "openid  wow.profile" }, 200).ownership_scope_missing,
    undefined,
  );
  assert.equal(normalizeTokenResponse({ access_token: "a" }, 200).ownership_scope_missing, undefined);
});

test("a malformed token response reports its shape and the upstream status without any value", () => {
  for (const payload of [
    {},
    { access_token: "" },
    { access_token: 7, expires_in: 1 },
    { access_token: "a", error: "x" },
  ]) {
    assert.throws(
      () => normalizeTokenResponse(payload, 201),
      (error: unknown) =>
        error instanceof BattleNetError &&
        error.status === 502 &&
        error.message === "Token Battle.net non valido." &&
        error.upstreamStatus === 201 &&
        error.reason === "token_shape",
    );
  }
  try {
    normalizeTokenResponse({ access_token: 7, expires_in: "1", error: "denied" }, 200);
  } catch (error) {
    assert.deepEqual((error as BattleNetError).tokenShape, {
      access_type: "number",
      expires_type: "string",
      error_present: true,
    });
  }
});

test("failure diagnostics expose only stage, status, reason and shapes", () => {
  const at = "2026-12-05T20:00:00.000Z";
  const shape = { sub_type: "string", id_type: "undefined" };
  assert.deepEqual(describeFailure(new Error("boom"), "account_store", shape, at), {
    stage: "account_store",
    http_status: null,
    reason: "stage_failure",
    exception_type: null,
    token_shape: null,
    identity_shape: shape,
    observed_at: at,
  });
  const network = new BattleNetError(503, "x", { reason: "provider_network", exceptionType: "TimeoutError" });
  assert.deepEqual(Object.keys(describeFailure(network, "userinfo", null, at)), [
    "stage",
    "http_status",
    "reason",
    "exception_type",
    "token_shape",
    "identity_shape",
    "observed_at",
  ]);
  assert.equal(describeFailure(network, "userinfo", null, at).reason, "provider_network");
  const rejected = new BattleNetError(502, "x", { upstreamStatus: 400 });
  assert.equal(failureOutcome(describeFailure(rejected, "token_exchange", null, at)), "failed_token_exchange_400");
  assert.equal(failureOutcome(describeFailure(new Error("x"), "session_store", null, at)), "failed_session_store");
});
