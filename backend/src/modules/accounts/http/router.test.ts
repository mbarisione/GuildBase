import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAccount } from "../../../../../tests/support/session.mjs";
import type { RequestContext } from "../../../shared/application/request-context.ts";
import { createTestDeps } from "../../../testing/fakes.ts";
import { createTestDatabase } from "../../../testing/test-database.ts";

const NOW = new Date("2026-12-05T20:00:00.000Z");
const HOST = "https://guildbase.test";
const ctx: RequestContext = { now: NOW, cors: { "Access-Control-Allow-Origin": "https://guildbase.test" } };
const CONFIGURED = {
  BLIZZARD_CLIENT_ID: "id",
  BLIZZARD_CLIENT_SECRET: "secret",
  BNET_TOKEN_KEY: "ab".repeat(32),
  ORGANIZERS_ENABLED: "true",
  TEST_ROSTER: { members: [{ id: "1" }] },
};

async function setup(bindings: Record<string, unknown> = CONFIGURED) {
  const db = createTestDatabase();
  const { deps } = createTestDeps({ db, bindings });
  const user = await seedAccount(db, { id: "u1", characterIds: ["1"], now: NOW });
  const route = (path: string, init: RequestInit = {}) => deps.apis.accounts.route(new Request(HOST + path, init), ctx);
  const signedIn = (method = "GET", extra: Record<string, string> = {}, body?: string) => ({
    method,
    headers: { ...user.headers(HOST, method), ...extra },
    ...(body === undefined ? {} : { body }),
  });
  return { db, deps, user, route, signedIn };
}

const rejection = async (promise: Promise<Response | null>) =>
  promise.then(
    () => "resolved",
    (error: { status?: number; message: string }) => [error.status, error.message],
  );

test("paths and methods that belong to other modules fall through", async () => {
  const { route } = await setup();
  for (const [path, method] of [
    ["/auth/status", "POST"],
    ["/auth/login", "POST"],
    ["/auth/nope", "GET"],
    ["/auth/logout/", "POST"],
    ["/agenda", "GET"],
    ["/accounts", "GET"],
  ] as const)
    assert.equal(await route(path, { method }), null, `${method} ${path}`);
});

test("the status route reports configuration with the private headers and no CORS", async () => {
  const configured = await (await setup()).route("/auth/status");
  assert.deepEqual(await configured?.json(), { configured: true, account_app: "/app/", login: "/auth/login" });
  assert.equal(configured?.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(configured?.headers.get("Cache-Control"), "no-store");
  assert.equal(configured?.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(configured?.headers.get("Access-Control-Allow-Origin"), null);
  assert.deepEqual(await (await (await setup({})).route("/auth/status"))?.json(), {
    configured: false,
    account_app: "/app/",
    login: "/auth/login",
  });
});

test("login answers 503 unconfigured, then redirects to Battle.net with a flow cookie", async () => {
  const unconfigured = await (await setup({})).route("/auth/login");
  assert.equal(unconfigured?.status, 503);
  assert.deepEqual(await unconfigured?.json(), { error: "Accesso Battle.net non ancora configurato." });
  const redirect = await (await setup()).route("/auth/login?proposal=" + "c".repeat(32));
  assert.equal(redirect?.status, 302);
  const location = new URL(redirect?.headers.get("Location") ?? "");
  assert.equal(location.origin + location.pathname, "https://oauth.battle.net/authorize");
  assert.equal(location.searchParams.get("redirect_uri"), HOST + "/auth/battlenet/callback");
  assert.match(
    redirect?.headers.get("Set-Cookie") ?? "",
    /^__Host-guildbase-oauth=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=300$/,
  );
  assert.equal(redirect?.headers.get("Cache-Control"), "no-store");
  assert.equal(redirect?.headers.get("Referrer-Policy"), "no-referrer");
});

test("the twenty-first login in a window is answered with 429", async () => {
  const { route } = await setup();
  for (let attempt = 0; attempt < 20; attempt++) assert.equal((await route("/auth/login"))?.status, 302);
  const limited = await route("/auth/login");
  assert.equal(limited?.status, 429);
  assert.deepEqual(await limited?.json(), { error: "Troppi tentativi di accesso. Riprova tra qualche minuto." });
});

test("entry sends a signed-in user to the app and everyone else to Battle.net", async () => {
  const { route, user } = await setup();
  const home = await route("/auth/entry", { headers: { Cookie: user.cookie } });
  assert.equal(home?.status, 303);
  assert.equal(home?.headers.get("Location"), HOST + "/app/#home");
  const proposal = "9".repeat(32);
  const calendar = await route("/auth/entry?proposal=" + proposal, { headers: { Cookie: user.cookie } });
  assert.equal(calendar?.headers.get("Location"), HOST + "/app/#calendar?proposal=" + proposal);
  assert.equal((await route("/auth/entry"))?.status, 302);
});

test("a callback without valid state sets no session and clears the flow cookie", async () => {
  const { route } = await setup();
  const response = await route("/auth/battlenet/callback?state=x&code=y");
  assert.equal(response?.status, 303);
  assert.equal(response?.headers.get("Location"), HOST + "/app/#account?login=invalid_state");
  assert.deepEqual(response?.headers.getSetCookie(), [
    "__Host-guildbase-oauth=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
  ]);
});

test("account routes check the origin, then organizer availability, then the session", async () => {
  const { route, user } = await setup();
  const foreign = { headers: { Origin: "https://elsewhere.test", Cookie: user.cookie } };
  assert.deepEqual(await rejection(route("/account/me", foreign)), [
    403,
    "Apri il tuo account sul dominio personale GuildBase.",
  ]);
  assert.deepEqual(await rejection(route("/auth/logout", { ...foreign, method: "POST" })), [
    403,
    "Apri il tuo account sul dominio personale GuildBase.",
  ]);
  const closed = await setup({ ...CONFIGURED, ORGANIZERS_ENABLED: "false" });
  const organizers = [403, "Non sono previsti organizzatori. Chi propone un gruppo ne gestisce la proposta."];
  assert.deepEqual(await rejection(closed.route("/account/admin/accounts")), organizers);
  assert.deepEqual(await rejection(closed.route("/account/bootstrap-organizer", { method: "POST" })), organizers);
  assert.deepEqual(await rejection(closed.route("/account/me")), [401, "Accedi con Battle.net per continuare."]);
});

test("the session route answers signed out without an error and signed in with the account", async () => {
  const { route, signedIn } = await setup();
  const out = await route("/account/session");
  assert.equal(out?.status, 200);
  assert.deepEqual(await out?.json(), { authenticated: false });
  const body = (await (await route("/account/session", signedIn()))?.json()) as Record<string, unknown>;
  assert.equal(body["authenticated"], true);
  assert.deepEqual(body["character_ids"], ["1"]);
  assert.equal(Object.keys(body)[0], "authenticated");
  assert.ok(!JSON.stringify(body).includes("token_hash"));
});

test("the admin listing is organizer only and lists every account", async () => {
  const { route, signedIn, db } = await setup();
  assert.deepEqual(await rejection(route("/account/admin/accounts", signedIn())), [
    403,
    "Questa operazione richiede il ruolo organizzatore.",
  ]);
  await db.prepare("INSERT INTO account_roles VALUES ('acct-u1','organizer')").run();
  const listing = (await (await route("/account/admin/accounts", signedIn()))?.json()) as { accounts: unknown[] };
  assert.deepEqual(listing, {
    accounts: [{ id: "acct-u1", subject: "fixture-u1", display_name: "u1", nickname: "u1", organizer: 1 }],
  });
});

test("methods other than GET and POST are refused only after authorization", async () => {
  const { route, signedIn } = await setup();
  assert.deepEqual(await rejection(route("/account/logout-all")), [401, "Accedi con Battle.net per continuare."]);
  assert.deepEqual(await rejection(route("/account/logout-all", signedIn())), [405, "Metodo non supportato."]);
  assert.deepEqual(await rejection(route("/auth/logout", signedIn())), [405, "Metodo non supportato."]);
  assert.deepEqual(await rejection(route("/account/preferences", signedIn("PUT"))), [405, "Metodo non supportato."]);
});

test("logout removes this session, logout-all every session, and both clear the cookie", async () => {
  const { route, signedIn, db, user } = await setup();
  await db
    .prepare("INSERT INTO account_sessions VALUES ('other','s2','acct-u1','c',?,?)")
    .bind(NOW.toISOString(), "2027-01-01T00:00:00.000Z")
    .run();
  const count = async () => (await db.prepare("SELECT COUNT(*) AS n FROM account_sessions").first<{ n: number }>())?.n;
  assert.equal(await count(), 2);
  const first = await route("/auth/logout", signedIn("POST"));
  assert.deepEqual(await first?.json(), { ok: true });
  assert.equal(
    first?.headers.get("Set-Cookie"),
    "__Host-guildbase-session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
  );
  assert.equal(await count(), 1);
  assert.deepEqual(await rejection(route("/account/logout-all", signedIn("POST"))), [
    401,
    "Accedi con Battle.net per continuare.",
  ]);
  await db
    .prepare("INSERT INTO account_sessions VALUES (?,?,?,?,?,?)")
    .bind("h", "s3", "acct-u1", user.csrf, NOW.toISOString(), "2027-01-01T00:00:00.000Z")
    .run();
  await seedAccount(db, { id: "u2", now: NOW });
  const again = await seedAccount(db, { id: "u3", now: NOW });
  const all = await route("/account/logout-all", { method: "POST", headers: again.headers(HOST, "POST") });
  assert.equal(all?.status, 200);
  assert.equal(await count(), 3);
});

test("bodies are limited to 8192 characters and must be JSON objects, all answered with 400", async () => {
  const { route, signedIn } = await setup();
  const post = (body: string) => route("/account/preferences", signedIn("POST", {}, body));
  const invalid = [400, "Richiesta non valida."];
  assert.deepEqual(await rejection(post(JSON.stringify({ pad: "x".repeat(9000) }))), invalid);
  assert.deepEqual(await rejection(post("{")), invalid);
  assert.deepEqual(await rejection(post("[]")), invalid);
  assert.deepEqual(await rejection(post("null")), invalid);
  assert.deepEqual(await rejection(post('"text"')), invalid);
  assert.deepEqual(await rejection(post("")), invalid);
  assert.deepEqual(await rejection(post("{}")), [400, "Preferenze non valide."]);
  const padded = JSON.stringify({ ids: [], dismissed: false, version: 0, pad: "x".repeat(8100) });
  assert.ok(padded.length <= 8192);
  assert.equal((await post(padded))?.status, 200);
});

test("unknown account operations are 404 and the body is validated before the path", async () => {
  const { route, signedIn } = await setup();
  assert.deepEqual(await rejection(route("/account/nope", signedIn("POST", {}, "{}"))), [
    404,
    "Operazione account non trovata.",
  ]);
  assert.deepEqual(await rejection(route("/account/me", signedIn("POST", {}, "{}"))), [
    404,
    "Operazione account non trovata.",
  ]);
  assert.deepEqual(await rejection(route("/account/nope", signedIn("POST", {}, "["))), [400, "Richiesta non valida."]);
});

test("organizer commands require the organizer role before reading the body", async () => {
  const { route, signedIn } = await setup();
  for (const path of ["/account/admin/roles", "/account/admin/revoke-sessions"])
    assert.deepEqual(await rejection(route(path, signedIn("POST", {}, "["))), [
      403,
      "Questa operazione richiede il ruolo organizzatore.",
    ]);
});

test("bootstrap confirms the key and only shortly after the login", async () => {
  const closed = await setup({ ...CONFIGURED, ORGANIZER_KEY: "key-1" });
  const post = (key: unknown) =>
    closed.route("/account/bootstrap-organizer", closed.signedIn("POST", {}, JSON.stringify({ key })));
  assert.deepEqual(await rejection(post("wrong")), [403, "Conferma organizzatore non valida."]);
  assert.deepEqual(await rejection(post(5)), [403, "Conferma organizzatore non valida."]);
  const ok = await post("key-1");
  assert.deepEqual(await ok?.json(), { ok: true });
  assert.deepEqual(await rejection(post("key-1")), [
    409,
    "Organizzatore già configurato. Rivolgiti a un organizzatore verificato.",
  ]);
  assert.deepEqual(
    await rejection((await setup(CONFIGURED)).route("/account/bootstrap-organizer", { method: "POST" })),
    [401, "Accedi con Battle.net per continuare."],
  );
});

test("bootstrap needs a login from the last fifteen minutes", async () => {
  const { db, deps } = await setup({ ...CONFIGURED, ORGANIZER_KEY: "key-1" });
  const old = await seedAccount(db, { id: "old", now: new Date(NOW.getTime() - 15 * 60_000 - 1) });
  const recent = await seedAccount(db, { id: "recent", now: new Date(NOW.getTime() - 15 * 60_000) });
  const post = (user: typeof old) =>
    deps.apis.accounts.route(
      new Request(HOST + "/account/bootstrap-organizer", {
        method: "POST",
        headers: user.headers(HOST, "POST"),
        body: JSON.stringify({ key: "key-1" }),
      }),
      ctx,
    );
  assert.deepEqual(await rejection(post(old)), [403, "Accedi nuovamente prima di confermare il ruolo."]);
  assert.equal((await post(recent))?.status, 200);
  assert.deepEqual(
    await db
      .prepare("SELECT account_id FROM account_roles")
      .all()
      .then((rows) => rows.results),
    [{ account_id: "acct-recent" }],
  );
});

test("a successful callback clears the flow cookie, then sets the 30 day session cookie, and the session works", async () => {
  const db = createTestDatabase();
  const provider = async (url: string): Promise<Response> => {
    if (url.endsWith("/token"))
      return Response.json({ access_token: "a", refresh_token: "r", expires_in: 3600, scope: "wow.profile" });
    if (url.endsWith("/userinfo")) return Response.json({ sub: "bnet-9", battletag: "Tester#1" });
    return Response.json({ wow_accounts: [{ characters: [{ id: 1 }] }] });
  };
  const { deps } = createTestDeps({ db, bindings: CONFIGURED, http: { battlenet: provider } });
  const route = (path: string, init: RequestInit = {}) => deps.apis.accounts.route(new Request(HOST + path, init), ctx);
  const login = await route("/auth/login");
  const state = new URL(login?.headers.get("Location") ?? "").searchParams.get("state") ?? "";
  const flowCookie = (login?.headers.get("Set-Cookie") ?? "").split(";")[0] ?? "";

  const forged = await route("/auth/battlenet/callback?state=" + "f".repeat(64) + "&code=x", {
    headers: { Cookie: flowCookie },
  });
  assert.equal(forged?.headers.get("Location"), HOST + "/app/#account?login=invalid_state");
  assert.equal(forged?.headers.getSetCookie().length, 1);

  const response = await route("/auth/battlenet/callback?state=" + state + "&code=fixture-code", {
    headers: { Cookie: flowCookie },
  });
  assert.equal(response?.status, 303);
  assert.equal(response?.headers.get("Location"), HOST + "/app/#account?login=ok");
  assert.equal(response?.headers.get("Cache-Control"), "no-store");
  assert.equal(response?.headers.get("Referrer-Policy"), "no-referrer");
  const cookies = response?.headers.getSetCookie() ?? [];
  assert.equal(cookies.length, 2);
  assert.equal(cookies[0], "__Host-guildbase-oauth=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
  assert.match(
    cookies[1] ?? "",
    /^__Host-guildbase-session=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$/,
  );
  const sessionCookie = (cookies[1] ?? "").split(";")[0] ?? "";
  const current = await route("/account/session", { headers: { Cookie: sessionCookie } });
  assert.equal(((await current?.json()) as { authenticated: boolean }).authenticated, true);
});
