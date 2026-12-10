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

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

function variantEnv() {
  const state = {
    sub: "fixture-new",
    token: "ok" as "ok" | "rejected" | "not-json",
    scope: "openid wow.profile",
    userinfo: "ok" as "ok" | "rejected" | "no-subject",
    profile: "ok" as "ok" | "server-error" | "not-json" | "other-namespace" | "incomplete" | "empty",
  };
  const fetchProvider = async (url: string): Promise<Response> => {
    if (url.endsWith("/token")) {
      if (state.token === "rejected") return Response.json({ error: "invalid_grant" }, { status: 400 });
      if (state.token === "not-json") return new Response("<html>");
      return Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 3600, scope: state.scope });
    }
    if (url.endsWith("/userinfo")) {
      if (state.userinfo === "rejected") return Response.json({}, { status: 401 });
      return Response.json(state.userinfo === "no-subject" ? { id: 7 } : { sub: state.sub, battletag: "Tester#1234" });
    }
    if (state.profile === "server-error") return new Response("", { status: 503 });
    if (state.profile === "not-json") return new Response("<html>");
    if (state.profile === "other-namespace")
      return Response.json({
        _links: { self: { href: "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-eu" } },
        wow_accounts: [],
      });
    if (state.profile === "incomplete") return Response.json({ wow_accounts: [{ characters: [{ id: "a" }] }, {}] });
    if (state.profile === "empty") return Response.json({ wow_accounts: [] });
    return Response.json({ wow_accounts: [{ characters: [{ id: "a" }, { id: 1234 }] }] });
  };
  return {
    state,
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

async function accountsAuthVariants(handle: Handle) {
  const { state, env } = variantEnv();
  const { users, inner, steps, call, close } = await fixture(handle, { env, users: USERS });
  const address = "203.0.113.50";
  await inner
    .prepare("INSERT INTO auth_rate VALUES (?,?,?)")
    .bind(
      sha256(address + "|" + Math.floor(NOW.getTime() / 600000)),
      20,
      new Date(NOW.getTime() + 600000).toISOString(),
    )
    .run();
  await call("GET /auth/login rate limited", "GET", "/auth/login", { headers: { "CF-Connecting-IP": address } });

  const callback = async (label: string, query: string, extra: string, proposal?: string) => {
    const login = await call(
      `GET /auth/login (${label})`,
      "GET",
      "/auth/login" + (proposal ? `?proposal=${proposal}` : ""),
    );
    const flow = new URL(login.headers.get("Location") ?? "https://fixture.invalid").searchParams.get("state") ?? "";
    const browser = /__Host-guildbase-oauth=([a-f0-9]+)/.exec(login.headers.get("Set-Cookie") ?? "")?.[1] ?? "";
    return call(`GET /auth/battlenet/callback ${label}`, "GET", `/auth/battlenet/callback?state=${flow}${query}`, {
      headers: { Cookie: `${OAUTH_COOKIE}=${browser}${extra}` },
    });
  };

  state.sub = "fixture-user-a";
  await callback("existing account replaces its session", "&code=fixture-code", `; ${users.a?.cookie ?? ""}`, PROPOSAL);
  await callback("existing account without session", "&code=fixture-code", "");
  state.scope = "openid";
  await callback("wow.profile scope missing", "&code=fixture-code", "");
  state.scope = "openid wow.profile";
  for (const profile of ["server-error", "not-json", "other-namespace", "incomplete", "empty"] as const) {
    state.profile = profile;
    await callback(`profile ${profile}`, "&code=fixture-code", "");
  }
  state.profile = "ok";
  await callback("code too long", `&code=${"x".repeat(4097)}`, "", PROPOSAL);
  state.userinfo = "rejected";
  await callback("userinfo rejected", "&code=fixture-code", "");
  state.userinfo = "no-subject";
  await callback("userinfo without subject", "&code=fixture-code", "", PROPOSAL);
  state.userinfo = "ok";
  state.token = "not-json";
  await callback("token not json", "&code=fixture-code", "");
  state.token = "ok";
  await inner.prepare("UPDATE accounts SET disabled_at=? WHERE id=?").bind(NOW.toISOString(), "acct-user-b").run();
  state.sub = "fixture-user-b";
  await callback("disabled account", "&code=fixture-code", "", PROPOSAL);
  close();
  return steps;
}

async function accountsAccountVariants(handle: Handle) {
  const { env } = configuredEnv();
  const { users, inner, steps, call, close } = await fixture(handle, {
    env,
    users: { ...USERS, c: { characters: [] }, d: { characters: [] } },
  });
  const created = NOW.toISOString();
  const expires = new Date(NOW.getTime() + 86400000).toISOString();
  const hash = (invite: string) => crypto.createHash("sha256").update(invite).digest("hex");
  await inner.batch([
    inner.prepare("INSERT INTO participants VALUES (?,?,?,?)").bind("legacy-1", "Legacy", hash("legacy-one"), created),
    inner.prepare("INSERT INTO participant_characters VALUES (?,?)").bind("legacy-1", "L1"),
    inner
      .prepare("INSERT INTO participants VALUES (?,?,?,?)")
      .bind("legacy-2", "Legacy Two", hash("legacy-two"), created),
    inner.prepare("INSERT INTO participant_characters VALUES (?,?)").bind("legacy-2", "L2"),
    inner.prepare("INSERT INTO ownership_proofs VALUES (?,?,?,?,1)").bind("acct-user-d", "L2", created, expires),
    inner.prepare("INSERT INTO ownership_proofs VALUES (?,?,?,?,1)").bind("acct-user-c", "L1", created, expires),
    inner.prepare("INSERT INTO groups VALUES (?,?,?,?,1,0,?)").bind("slot-1", expires, "d", "user-d", created),
  ]);
  await call("POST /account/link-legacy character not verified", "POST", "/account/link-legacy", {
    user: users.a,
    body: { invite: "legacy-one" },
  });
  await call("POST /account/link-legacy invalid invite", "POST", "/account/link-legacy", {
    user: users.a,
    body: { invite: 5 },
  });
  await call("POST /account/link-legacy conflicting data", "POST", "/account/link-legacy", {
    user: users.d,
    body: { invite: "legacy-two" },
  });
  await call("POST /account/bootstrap-organizer old login", "POST", "/account/bootstrap-organizer", {
    user: users.a,
    body: { key: ORGANIZER_KEY },
    now: new Date(NOW.getTime() + 16 * 60000),
  });
  await call("POST /account/preferences main not selected", "POST", "/account/preferences", {
    user: users.a,
    body: { ids: ["a"], mainId: "b", dismissed: false, version: 0 },
  });
  await call("GET /account/me two days later", "GET", "/account/me", {
    user: users.a,
    now: new Date(NOW.getTime() + 2 * 86400000),
  });
  await call("POST /account/admin/roles unknown account", "POST", "/account/admin/roles", {
    user: users.o,
    body: { account_id: "acct-unknown", role: "organizer" },
  });
  await call("POST /account/admin/revoke-sessions invalid", "POST", "/account/admin/revoke-sessions", {
    user: users.o,
    body: { account_id: 5 },
  });
  await call("POST /account/admin/revoke-sessions own account", "POST", "/account/admin/revoke-sessions", {
    user: users.o,
    body: { account_id: "acct-user-o" },
  });
  await call("GET /account/session after revocation", "GET", "/account/session", { user: users.o });
  close();
  return steps;
}

export const scenarios: ScenarioSet = {
  "accounts-auth": accountsAuth,
  "accounts-account": accountsAccount,
  "accounts-unconfigured": accountsUnconfigured,
  "accounts-auth-variants": accountsAuthVariants,
  "accounts-account-variants": accountsAccountVariants,
};
