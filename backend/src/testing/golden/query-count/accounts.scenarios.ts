import crypto from "node:crypto";
import { fixture, NOW, type Fixture, type Handle, type ScenarioSet } from "../query-scenarios.ts";

const PROPOSAL = "0123456789abcdef".repeat(2);
const OAUTH_COOKIE = "__Host-guildbase-oauth";
const ORGANIZER_KEY = "k".repeat(32);
const USERS = { a: { characters: ["a"] }, b: { characters: ["b"] }, o: { characters: ["o"], organizer: true } };

function configuredEnv() {
  const provider = { mode: "ok" as "ok" | "token-rejected" };
  const fetchProvider = async (url: string): Promise<Response> => {
    if (url.endsWith("/token"))
      return provider.mode === "ok"
        ? Response.json({
            access_token: "access",
            refresh_token: "refresh",
            expires_in: 3600,
            scope: "openid wow.profile",
          })
        : Response.json({ error: "invalid_grant" }, { status: 400 });
    if (url.endsWith("/userinfo")) return Response.json({ sub: "fixture-new", battletag: "Tester#1234" });
    return Response.json({ wow_accounts: [{ characters: [{ id: "a" }] }] });
  };
  return {
    provider,
    env: {
      BLIZZARD_CLIENT_ID: "client-id",
      BLIZZARD_CLIENT_SECRET: "client-secret",
      BNET_TOKEN_KEY: "0123456789abcdef".repeat(4),
      ORGANIZERS_ENABLED: "true",
      ORGANIZER_KEY,
      TEST_ROSTER: { members: ["a", "b", "o"].map((id) => ({ id })) },
      TEST_BNET_FETCH: fetchProvider,
    },
  };
}

async function authorizeFlow(call: Fixture["call"], name: string, query: string) {
  const login = await call(`GET /auth/login (${name})`, "GET", "/auth/login");
  const state = new URL(login.headers.get("Location") ?? "https://fixture.invalid").searchParams.get("state") ?? "";
  const browser = /__Host-guildbase-oauth=([a-f0-9]+)/.exec(login.headers.get("Set-Cookie") ?? "")?.[1] ?? "";
  return (label: string) =>
    call(label, "GET", `/auth/battlenet/callback?state=${state}${query}`, {
      headers: { Cookie: `${OAUTH_COOKIE}=${browser}` },
    });
}

async function accountsAuth(handle: Handle) {
  const { provider, env } = configuredEnv();
  const { users, steps, call, close } = await fixture(handle, { env, users: USERS });
  await call("GET /auth/status", "GET", "/auth/status");
  await call("GET /auth/login", "GET", "/auth/login", { headers: { "CF-Connecting-IP": "203.0.113.9" } });
  await call("GET /auth/login with proposal", "GET", `/auth/login?proposal=${PROPOSAL}`);
  await call("GET /auth/entry signed out", "GET", "/auth/entry");
  await call("GET /auth/entry signed in", "GET", "/auth/entry", { user: users.a });
  await call("GET /auth/entry signed in with proposal", "GET", `/auth/entry?proposal=${PROPOSAL}`, { user: users.a });
  await call("GET /auth/battlenet/callback without state", "GET", "/auth/battlenet/callback");
  await call("GET /auth/battlenet/callback unknown state", "GET", `/auth/battlenet/callback?state=${"a".repeat(64)}`, {
    headers: { Cookie: `${OAUTH_COOKIE}=${"b".repeat(64)}` },
  });
  const success = await authorizeFlow(call, "success", "&code=fixture-code");
  await success("GET /auth/battlenet/callback success");
  await success("GET /auth/battlenet/callback replayed state");
  const denied = await authorizeFlow(call, "denied", "&error=access_denied");
  await denied("GET /auth/battlenet/callback denied");
  const missing = await authorizeFlow(call, "no code", "");
  await missing("GET /auth/battlenet/callback without code");
  provider.mode = "token-rejected";
  const rejected = await authorizeFlow(call, "token rejected", "&code=fixture-code");
  await rejected("GET /auth/battlenet/callback token rejected");
  await call("GET /auth/logout signed out", "GET", "/auth/logout");
  await call("GET /auth/logout signed in", "GET", "/auth/logout", { user: users.a });
  await call("GET /auth/nope", "GET", "/auth/nope");
  await call("POST /auth/logout signed out", "POST", "/auth/logout", { body: {} });
  await call("POST /auth/logout", "POST", "/auth/logout", { user: users.b, body: {} });
  close();
  return steps;
}

async function accountsAccount(handle: Handle) {
  const { env } = configuredEnv();
  const { users, inner, steps, call, close } = await fixture(handle, {
    env,
    users: { ...USERS, c: { characters: [] } },
  });
  const created = NOW.toISOString();
  const expires = new Date(NOW.getTime() + 86400000).toISOString();
  await inner.batch([
    inner
      .prepare("INSERT INTO participants VALUES (?,?,?,?)")
      .bind("legacy-1", "Legacy", crypto.createHash("sha256").update("legacy-invite").digest("hex"), created),
    inner.prepare("INSERT INTO participant_characters VALUES (?,?)").bind("legacy-1", "L1"),
    inner.prepare("INSERT INTO ownership_proofs VALUES (?,?,?,?,1)").bind("acct-user-c", "L1", created, expires),
  ]);
  await call("GET /account/session signed out", "GET", "/account/session");
  await call("GET /account/session", "GET", "/account/session", { user: users.a });
  await call("GET /account/me signed out", "GET", "/account/me");
  await call("GET /account/me", "GET", "/account/me", { user: users.a });
  await call("GET /account/me foreign origin", "GET", "/account/me", {
    headers: { Origin: "https://mbarisione.github.io", Cookie: users.a?.cookie ?? "" },
  });
  await call("GET /account/admin/accounts member", "GET", "/account/admin/accounts", { user: users.a });
  await call("GET /account/admin/accounts organizer", "GET", "/account/admin/accounts", { user: users.o });
  const preferences = (version: number, ids: string[] = ["a"]) => ({
    ids,
    mainId: ids[0] ?? null,
    dismissed: false,
    version,
  });
  await call("POST /account/preferences", "POST", "/account/preferences", { user: users.a, body: preferences(0) });
  await call("POST /account/preferences stale version", "POST", "/account/preferences", {
    user: users.a,
    body: preferences(0),
  });
  await call("POST /account/preferences not owned", "POST", "/account/preferences", {
    user: users.a,
    body: preferences(1, ["b"]),
  });
  await call("POST /account/preferences invalid", "POST", "/account/preferences", {
    user: users.a,
    body: { ids: "a" },
  });
  await call("POST /account/preferences invalid json", "POST", "/account/preferences", { user: users.a, raw: "{" });
  await call("POST /account/preferences oversized", "POST", "/account/preferences", {
    user: users.a,
    raw: JSON.stringify({ pad: "x".repeat(9000) }),
  });
  await call("GET /account/logout-all wrong method", "GET", "/account/logout-all", { user: users.a });
  await call("POST /account/nope", "POST", "/account/nope", { user: users.a, body: {} });
  await call("POST /account/admin/roles invalid", "POST", "/account/admin/roles", {
    user: users.o,
    body: { account_id: "acct-user-b", role: "chief" },
  });
  await call("POST /account/admin/roles promote", "POST", "/account/admin/roles", {
    user: users.o,
    body: { account_id: "acct-user-b", role: "organizer" },
  });
  await call("POST /account/admin/roles demote", "POST", "/account/admin/roles", {
    user: users.o,
    body: { account_id: "acct-user-b", role: "member" },
  });
  await call("POST /account/admin/roles demote last", "POST", "/account/admin/roles", {
    user: users.o,
    body: { account_id: "acct-user-o", role: "member" },
  });
  await call("POST /account/admin/revoke-sessions invalid", "POST", "/account/admin/revoke-sessions", {
    user: users.o,
    body: {},
  });
  await call("POST /account/admin/revoke-sessions", "POST", "/account/admin/revoke-sessions", {
    user: users.o,
    body: { account_id: "acct-user-b" },
  });
  await call("POST /account/bootstrap-organizer wrong key", "POST", "/account/bootstrap-organizer", {
    user: users.a,
    body: { key: "wrong" },
  });
  await call("POST /account/bootstrap-organizer", "POST", "/account/bootstrap-organizer", {
    user: users.a,
    body: { key: ORGANIZER_KEY },
  });
  await call("POST /account/bootstrap-organizer again", "POST", "/account/bootstrap-organizer", {
    user: users.o,
    body: { key: ORGANIZER_KEY },
  });
  await call("POST /account/link-legacy unknown invite", "POST", "/account/link-legacy", {
    user: users.a,
    body: { invite: "unknown" },
  });
  await call("POST /account/link-legacy", "POST", "/account/link-legacy", {
    user: users.c,
    body: { invite: "legacy-invite" },
  });
  await call("POST /account/logout-all", "POST", "/account/logout-all", { user: users.a, body: {} });
  close();
  return steps;
}

async function accountsUnconfigured(handle: Handle) {
  const { users, steps, call, close } = await fixture(handle);
  await call("GET /auth/status", "GET", "/auth/status");
  await call("GET /auth/login", "GET", "/auth/login");
  await call("GET /auth/entry signed out", "GET", "/auth/entry");
  await call("GET /auth/battlenet/callback", "GET", `/auth/battlenet/callback?state=${"a".repeat(64)}&code=x`, {
    headers: { Cookie: `${OAUTH_COOKIE}=${"b".repeat(64)}` },
  });
  await call("GET /account/admin/accounts organizers disabled", "GET", "/account/admin/accounts", { user: users.a });
  await call("POST /account/bootstrap-organizer organizers disabled", "POST", "/account/bootstrap-organizer", {
    user: users.a,
    body: { key: ORGANIZER_KEY },
  });
  close();
  return steps;
}

export const scenarios: ScenarioSet = {
  "accounts-auth": accountsAuth,
  "accounts-account": accountsAccount,
  "accounts-unconfigured": accountsUnconfigured,
};
