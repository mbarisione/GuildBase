import assert from "node:assert/strict";
import { test } from "node:test";
import { bearerToken, claimsAreValid, expectedIdentity, type JwtClaims } from "./pipeline-claims.ts";

const NOW_MS = Date.parse("2026-12-05T20:00:00Z");
const NOW = NOW_MS / 1000;
const expected = expectedIdentity("https://fixture/app/", undefined, NOW_MS);
const header = { alg: "RS256", kid: "fixture" };
const claims = (patch: JwtClaims & Record<string, unknown> = {}): JwtClaims => ({
  iss: "https://token.actions.githubusercontent.com",
  aud: "https://fixture/collection",
  repository: "mbarisione/GuildBase",
  repository_id: "1477827028",
  repository_owner_id: 161491242,
  ref: "refs/heads/main",
  workflow_ref: "mbarisione/GuildBase/.github/workflows/update.yml@refs/heads/main",
  event_name: "schedule",
  run_id: 99,
  iat: NOW,
  nbf: NOW - 5,
  exp: NOW + 300,
  ...patch,
});

test("the expected audience is the app origin plus /collection and the ref follows COLLECTION_REF", () => {
  assert.equal(expected.audience, "https://fixture/collection");
  assert.equal(expected.ref, "refs/heads/main");
  assert.equal(expectedIdentity("https://x.test/a/b", "release", NOW_MS).ref, "refs/heads/release");
  assert.throws(() => expectedIdentity("", undefined, NOW_MS));
});

test("a token with every exact claim is accepted, with numeric ids tolerated like the old String() comparison", () => {
  assert.equal(claimsAreValid(header, claims(), expected), true);
  assert.equal(claimsAreValid(header, claims({ event_name: "workflow_dispatch" }), expected), true);
});

test("each identity claim is required exactly", () => {
  const rejected: Record<string, unknown>[] = [
    { iss: "https://example.test" },
    { aud: "https://other/collection" },
    { repository: "someone/else" },
    { repository_id: "1" },
    { repository_owner_id: "1" },
    { ref: "refs/heads/fork" },
    { workflow_ref: "mbarisione/GuildBase/.github/workflows/other.yml@refs/heads/main" },
    { event_name: "pull_request" },
    { event_name: ["schedule"] },
    { run_id: "12a" },
    { run_id: undefined },
  ];
  for (const patch of rejected)
    assert.equal(claimsAreValid(header, claims(patch), expected), false, JSON.stringify(patch));
});

test("expired, not-yet-valid, future-issued and long-lived tokens are rejected", () => {
  assert.equal(claimsAreValid(header, claims({ exp: NOW - 1 }), expected), false);
  assert.equal(claimsAreValid(header, claims({ exp: NOW }), expected), false);
  assert.equal(claimsAreValid(header, claims({ iat: NOW + 31, exp: NOW + 300 }), expected), false);
  assert.equal(claimsAreValid(header, claims({ iat: NOW + 30, exp: NOW + 300 }), expected), true);
  assert.equal(claimsAreValid(header, claims({ nbf: NOW + 31 }), expected), false);
  assert.equal(claimsAreValid(header, claims({ nbf: NOW + 30 }), expected), true);
  assert.equal(claimsAreValid(header, claims({ iat: NOW - 1, exp: NOW + 600 }), expected), false);
  assert.equal(claimsAreValid(header, claims({ iat: NOW, exp: NOW + 600 }), expected), true);
  assert.equal(claimsAreValid(header, claims({ exp: undefined }), expected), false);
});

test("only RS256 headers with a key id are accepted", () => {
  assert.equal(claimsAreValid({ alg: "HS256", kid: "fixture" }, claims(), expected), false);
  assert.equal(claimsAreValid({ alg: "none", kid: "fixture" }, claims(), expected), false);
  assert.equal(claimsAreValid({ alg: "RS256" }, claims(), expected), false);
  assert.equal(claimsAreValid({ alg: "RS256", kid: "" }, claims(), expected), false);
});

test("bearer tokens are limited to the URL-safe alphabet and 12000 characters", () => {
  assert.equal(bearerToken("Bearer a.b-c_d"), "a.b-c_d");
  assert.equal(bearerToken("Bearer " + "a".repeat(12000))?.length, 12000);
  assert.equal(bearerToken("Bearer " + "a".repeat(12001)), null);
  for (const header of [null, "", "Basic abc", "Bearer ", "Bearer a b", "bearer abc", "Bearer a+b"])
    assert.equal(bearerToken(header), null, String(header));
});
