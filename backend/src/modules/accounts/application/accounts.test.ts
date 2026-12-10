import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAccount, type SeededAccount } from "../../../../../tests/support/session.mjs";
import { AppError } from "../../../shared/domain/app-error.ts";
import { createTestDatabase } from "../../../testing/test-database.ts";
import { createAccountsCrypto } from "../infrastructure/accounts-crypto.ts";
import { createAccountsRepository } from "../infrastructure/accounts-repository.ts";
import { createTokenSealer } from "../infrastructure/token-sealer.ts";
import { cleanupAccounts, changeRole, linkLegacyParticipant } from "./administration.ts";
import { assertOwned, discover, owned, refreshOwnership, rememberTokens } from "./ownership.ts";
import type { AccountsDeps, BattleNetGateway } from "./ports.ts";
import { me, savePreferences } from "./profile.ts";
import { authorize, csrf, session } from "./session.ts";
import { completeLogin, startLogin } from "./sign-in.ts";

const NOW = new Date("2026-12-05T20:00:00.000Z");
const HOST = "https://guildbase.test";
const KEY = "ab".repeat(32);

interface Script {
  token: () => Response | Promise<Response>;
  userinfo: () => Response | Promise<Response>;
  profile: () => Response | Promise<Response>;
  roster: () => { members: { id: string }[] };
}

async function setup(script: Partial<Script> = {}, config: Partial<AccountsDeps["config"]> = {}) {
  const db = createTestDatabase();
  const calls: string[] = [];
  const full: Script = {
    token: () =>
      Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 3600, scope: "wow.profile" }),
    userinfo: () => Response.json({ sub: "bnet-1", battletag: "Tester#1" }),
    profile: () => Response.json({ wow_accounts: [{ characters: [{ id: 1 }, { id: 2 }, { id: 99 }] }] }),
    roster: () => ({ members: [{ id: "1" }, { id: "2" }, { id: "3" }] }),
    ...script,
  };
  const battlenet: BattleNetGateway = {
    exchangeToken: async (params) => {
      calls.push("token:" + params["grant_type"]);
      return full.token();
    },
    fetchUserInfo: async () => {
      calls.push("userinfo");
      return full.userinfo();
    },
    fetchProfile: async () => {
      calls.push("profile");
      return full.profile();
    },
  };
  const deps: AccountsDeps = {
    config: {
      ORGANIZERS_ENABLED: "true",
      ORGANIZER_KEY: "organizer-key",
      BLIZZARD_CLIENT_ID: "id",
      BLIZZARD_CLIENT_SECRET: "secret",
      BNET_TOKEN_KEY: KEY,
      ...config,
    },
    repository: createAccountsRepository(db),
    battlenet,
    roster: { roster: async () => full.roster() },
    sealer: createTokenSealer({ BNET_TOKEN_KEY: KEY }),
    crypto: createAccountsCrypto(),
  };
  const value = async (sql: string, ...binds: (string | number)[]) =>
    await db
      .prepare(sql)
      .bind(...binds)
      .first<Record<string, unknown>>();
  return { db, deps, calls, value };
}

const actorOf = async (deps: AccountsDeps, user: SeededAccount, now = NOW) => {
  const request = new Request(HOST + "/account/me", { headers: { Cookie: user.cookie } });
  const actor = await session(deps, request, now);
  assert.ok(actor);
  return actor;
};

const status = async (error: unknown) => (error instanceof AppError ? [error.status, error.message] : ["other"]);

test("a session needs a well formed cookie, an unexpired row and an enabled account", async () => {
  const { db, deps } = await setup();
  const user = await seedAccount(db, { id: "u1", characterIds: ["1"], now: NOW });
  const request = (cookie: string) => new Request(HOST + "/account/me", { headers: { Cookie: cookie } });
  assert.equal(await session(deps, request("__Host-guildbase-session=" + "a".repeat(64)), NOW), null);
  assert.equal(await session(deps, request("__Host-guildbase-session=short"), NOW), null);
  assert.equal(await session(deps, new Request(HOST), NOW), null);
  const actor = await session(deps, request(user.cookie), NOW);
  assert.equal(actor?.id, "u1");
  assert.equal(actor?.participant_id, "u1");
  assert.equal(actor?.account_id, "acct-u1");
  assert.equal(actor?.session_id, "sess-u1");
  assert.equal(actor?.organizer, false);
  assert.equal(await session(deps, request(user.cookie), new Date(NOW.getTime() + 31 * 86_400_000)), null);
  await db.prepare("UPDATE accounts SET disabled_at=? WHERE id=?").bind(NOW.toISOString(), "acct-u1").run();
  assert.equal(await session(deps, request(user.cookie), NOW), null);
});

test("the organizer flag needs both the role row and ORGANIZERS_ENABLED", async () => {
  const on = await setup();
  const boss = await seedAccount(on.db, { id: "boss", organizer: true, now: NOW });
  assert.equal((await actorOf(on.deps, boss)).organizer, true);
  const off = await setup({}, { ORGANIZERS_ENABLED: "yes" });
  const other = await seedAccount(off.db, { id: "boss", organizer: true, now: NOW });
  assert.equal((await actorOf(off.deps, other)).organizer, false);
});

test("authorize answers 401 signed out, 403 for a non organizer admin call and checks CSRF only off GET", async () => {
  const { db, deps } = await setup();
  const user = await seedAccount(db, { id: "u1", now: NOW });
  const post = (headers: Record<string, string>) =>
    new Request(HOST + "/x", { method: "POST", headers: { Cookie: user.cookie, ...headers } });
  assert.deepEqual(await authorize(deps, new Request(HOST + "/x"), NOW).catch(status), [
    401,
    "Accedi con Battle.net per continuare.",
  ]);
  assert.equal((await authorize(deps, new Request(HOST + "/x", { headers: { Cookie: user.cookie } }), NOW)).id, "u1");
  assert.deepEqual(
    await authorize(deps, new Request(HOST + "/x", { headers: { Cookie: user.cookie } }), NOW, true).catch(status),
    [403, "Questa operazione richiede il ruolo organizzatore."],
  );
  const csrfMessage = "Richiesta non verificata. Ricarica la pagina dell’account.";
  assert.deepEqual(await authorize(deps, post({}), NOW).catch(status), [403, csrfMessage]);
  assert.deepEqual(await authorize(deps, post({ Origin: HOST }), NOW).catch(status), [403, csrfMessage]);
  assert.deepEqual(await authorize(deps, post({ "X-GuildBase-CSRF": user.csrf }), NOW).catch(status), [
    403,
    csrfMessage,
  ]);
  assert.deepEqual(
    await authorize(deps, post({ Origin: "https://evil.test", "X-GuildBase-CSRF": user.csrf }), NOW).catch(status),
    [403, csrfMessage],
  );
  assert.equal((await authorize(deps, post({ Origin: HOST, "X-GuildBase-CSRF": user.csrf }), NOW)).id, "u1");
  const actor = await actorOf(deps, user);
  assert.throws(() => csrf(post({ Origin: HOST }), actor), AppError);
});

test("owned characters are the active unexpired proofs of the actor that are still in the guild roster", async () => {
  const { db, deps } = await setup({ roster: () => ({ members: [{ id: "1" }, { id: "2" }] }) });
  const user = await seedAccount(db, { id: "u1", characterIds: ["1", "2", "3"], now: NOW });
  const actor = await actorOf(deps, user);
  assert.deepEqual((await owned(deps, actor, NOW)).sort(), ["1", "2"]);
  await db.prepare("UPDATE ownership_proofs SET active=0 WHERE character_id=?").bind("2").run();
  assert.deepEqual(await owned(deps, actor, NOW), ["1"]);
  assert.deepEqual(await owned(deps, actor, new Date(NOW.getTime() + 31 * 86_400_000)), []);
  assert.deepEqual(await assertOwned(deps, actor, "3", NOW).catch(status), [
    403,
    "Personaggio non verificato per questo account. Aggiorna il collegamento Battle.net o risolvi l’associazione precedente.",
  ]);
  await assertOwned(deps, actor, "1", NOW);
});

test("a failing roster aborts the ownership query result with its own error", async () => {
  const { db, deps } = await setup({
    roster: () => {
      throw new AppError(503, "Roster non aggiornato per verificare le associazioni.");
    },
  });
  const user = await seedAccount(db, { id: "u1", characterIds: ["1"], now: NOW });
  assert.deepEqual(await owned(deps, await actorOf(deps, user), NOW).catch(status), [
    503,
    "Roster non aggiornato per verificare le associazioni.",
  ]);
});

const account = { id: "acct-u1", participant_id: "u1" };

test("discovery records an unavailable status without a profile call when the wow.profile scope is missing", async () => {
  const { db, deps, calls, value } = await setup();
  await seedAccount(db, { id: "u1", now: NOW });
  await discover(deps, account, "token", NOW, true);
  assert.deepEqual(calls, []);
  const row = await value("SELECT * FROM ownership_status WHERE account_id=?", "acct-u1");
  assert.equal(row?.["outcome"], "unavailable");
  assert.equal(row?.["http_status"], null);
  assert.equal(row?.["last_valid_at"], null);
  assert.equal(row?.["message"], "Accesso riuscito, ma il consenso wow.profile non è disponibile.");
});

test("discovery distinguishes a network failure, an HTTP error, bad JSON and an unreachable roster", async () => {
  const cases: [Partial<Script>, string, number | null, string][] = [
    [
      {
        profile: () => {
          throw new Error("down");
        },
      },
      "failed",
      null,
      "Identità verificata; richiesta dei personaggi non riuscita.",
    ],
    [
      { profile: () => new Response("", { status: 503 }) },
      "failed",
      503,
      "Identità verificata; il profilo account Forever EU ha risposto HTTP 503.",
    ],
    [
      { profile: () => new Response("<html>") },
      "unavailable",
      200,
      "Identità verificata; risposta del profilo account non valida.",
    ],
    [
      {
        roster: () => {
          throw new Error("no roster");
        },
      },
      "failed",
      200,
      "Identità verificata; roster non disponibile per confrontare gli identificatori.",
    ],
  ];
  for (const [script, outcome, http, message] of cases) {
    const { db, deps, value } = await setup(script);
    await seedAccount(db, { id: "u1", now: NOW });
    await discover(deps, account, "token", NOW);
    const row = await value(
      "SELECT outcome,http_status,message,last_valid_at FROM ownership_status WHERE account_id=?",
      "acct-u1",
    );
    assert.deepEqual({ ...row }, { outcome, http_status: http, message, last_valid_at: null }, message);
    assert.equal((await value("SELECT COUNT(*) AS n FROM ownership_proofs"))?.["n"], 0);
  }
});

test("a complete profile replaces the proofs; an incomplete one only adds the explicit matches", async () => {
  const complete = await setup();
  await seedAccount(complete.db, { id: "u1", characterIds: ["3"], now: NOW });
  await discover(complete.deps, account, "token", NOW);
  const rows = (
    await complete.db.prepare("SELECT character_id,active FROM ownership_proofs ORDER BY character_id").all()
  ).results;
  assert.deepEqual(rows, [
    { character_id: "1", active: 1 },
    { character_id: "2", active: 1 },
    { character_id: "3", active: 0 },
  ]);
  const status1 = await complete.value("SELECT outcome,character_count,guild_count FROM ownership_status");
  assert.deepEqual({ ...status1 }, { outcome: "ok", character_count: 3, guild_count: 2 });

  const partial = await setup({ profile: () => Response.json({ wow_accounts: [{ characters: [{ id: 1 }] }, {}] }) });
  await seedAccount(partial.db, { id: "u1", characterIds: ["3"], now: NOW });
  await discover(partial.deps, account, "token", NOW);
  assert.deepEqual(
    (await partial.db.prepare("SELECT character_id,active FROM ownership_proofs ORDER BY character_id").all()).results,
    [
      { character_id: "1", active: 1 },
      { character_id: "3", active: 1 },
    ],
  );
  assert.equal((await partial.value("SELECT outcome FROM ownership_status"))?.["outcome"], "partial");
});

test("an existing association with another participant is never taken over", async () => {
  const { db, deps } = await setup();
  await seedAccount(db, { id: "u1", now: NOW });
  await seedAccount(db, { id: "u2", characterIds: ["1"], now: NOW });
  await discover(deps, account, "token", NOW);
  const owner = await db.prepare("SELECT participant_id FROM participant_characters WHERE character_id='1'").first();
  assert.deepEqual(owner, { participant_id: "u2" });
});

test("refreshing ownership honours the retry window and does nothing without stored tokens", async () => {
  const { db, deps, calls } = await setup();
  const user = await seedAccount(db, { id: "u1", now: NOW });
  const actor = await actorOf(deps, user);
  await refreshOwnership(deps, actor, NOW);
  assert.deepEqual(calls, []);
  await rememberTokens(deps, account, { access_token: "access", refresh_token: "refresh", expires_in: 3600 }, NOW);
  await refreshOwnership(deps, actor, NOW);
  assert.deepEqual(calls, ["profile"]);
  await refreshOwnership(deps, actor, new Date(NOW.getTime() + 1000));
  assert.deepEqual(calls, ["profile"]);
});

test("an expired access token is renewed with the refresh token and keeps the original storage time", async () => {
  const { db, deps, calls, value } = await setup({
    token: () => Response.json({ access_token: "renewed", expires_in: 100 }),
  });
  const user = await seedAccount(db, { id: "u1", now: NOW });
  const actor = await actorOf(deps, user);
  await rememberTokens(deps, account, { access_token: "old", refresh_token: "refresh", expires_in: 10 }, NOW);
  const later = new Date(NOW.getTime() + 2 * 3_600_000);
  await refreshOwnership(deps, actor, later);
  assert.deepEqual(calls, ["token:refresh_token", "profile"]);
  const stored = await value("SELECT * FROM account_tokens");
  assert.equal(stored?.["stored_at"], NOW.toISOString());
  assert.equal(stored?.["expires_at"], new Date(later.getTime() + 100_000).toISOString());
  assert.equal(await deps.sealer.open("acct-u1", "access", stored?.["access_cipher"] as string), "renewed");
  assert.equal(await deps.sealer.open("acct-u1", "refresh", stored?.["refresh_cipher"] as string), "refresh");
});

test("an expired access token without a refresh token cannot be renewed and records nothing", async () => {
  const { db, deps, calls, value } = await setup();
  const user = await seedAccount(db, { id: "u1", now: NOW });
  const actor = await actorOf(deps, user);
  await rememberTokens(deps, account, { access_token: "old", expires_in: 10 }, NOW);
  await refreshOwnership(deps, actor, new Date(NOW.getTime() + 2 * 3_600_000));
  assert.deepEqual(calls, []);
  assert.equal(await value("SELECT * FROM ownership_status"), null);
});

test("any failure while refreshing is swallowed into a failed status asking to relink", async () => {
  const { db, deps, value } = await setup({ token: () => new Response("", { status: 400 }) });
  const user = await seedAccount(db, { id: "u1", now: NOW });
  const actor = await actorOf(deps, user);
  await rememberTokens(deps, account, { access_token: "old", refresh_token: "refresh", expires_in: 10 }, NOW);
  await refreshOwnership(deps, actor, new Date(NOW.getTime() + 2 * 3_600_000));
  const row = await value("SELECT outcome,http_status,message FROM ownership_status");
  assert.deepEqual(
    { ...row },
    {
      outcome: "failed",
      http_status: null,
      message: "Ricollega Battle.net per aggiornare la verifica dei personaggi.",
    },
  );
});

test("tokens are stored sealed and their lifetime is capped at thirty days", async () => {
  const { db, deps, value } = await setup();
  await seedAccount(db, { id: "u1", now: NOW });
  await rememberTokens(deps, account, { access_token: "access", expires_in: 90 * 86_400 }, NOW);
  const row = await value("SELECT * FROM account_tokens");
  assert.equal(row?.["refresh_cipher"], null);
  assert.equal(row?.["expires_at"], new Date(NOW.getTime() + 30 * 86_400_000).toISOString());
  assert.ok(!JSON.stringify(row).includes('access"'));
});

test("preferences are saved against the stored version and rejected when stale or not owned", async () => {
  const { db, deps } = await setup();
  const user = await seedAccount(db, { id: "u1", characterIds: ["1", "2"], now: NOW });
  const actor = await actorOf(deps, user);
  const update = (patch: Record<string, unknown>) =>
    savePreferences(deps, actor, { ids: ["1"], mainId: "1", dismissed: true, version: 0, ...patch }, NOW);
  const saved = await update({});
  assert.deepEqual(saved.preferences, { ids: ["1"], mainId: "1", dismissed: true, version: 1 });
  assert.deepEqual(await update({}).catch(status), [
    409,
    "Preferenze modificate su un altro dispositivo. Aggiorna prima di riprovare.",
  ]);
  assert.deepEqual(await update({ version: 1, ids: ["9"], mainId: null }).catch(status), [
    403,
    "Seleziona solo personaggi di proprietà verificata nella gilda.",
  ]);
  assert.deepEqual(await update({ ids: "1" }).catch(status), [400, "Preferenze non valide."]);
});

test("me reports ownership as expired a day after the last valid check and flags conflicts and bootstrap", async () => {
  const { db, deps } = await setup();
  const user = await seedAccount(db, { id: "u1", characterIds: ["1"], now: NOW });
  await seedAccount(db, { id: "u2", now: NOW });
  await db
    .prepare("INSERT INTO ownership_proofs VALUES (?,?,?,?,1)")
    .bind("acct-u2", "1", NOW.toISOString(), new Date(NOW.getTime() + 86_400_000).toISOString())
    .run();
  const actor = await actorOf(deps, user);
  await discover(deps, account, "token", NOW);
  const fresh = await me(deps, actor, NOW);
  assert.equal(fresh.ownership?.outcome, "ok");
  assert.equal(fresh.bootstrap_available, true);
  assert.deepEqual(fresh.association_conflicts, []);
  const stale = await me(deps, actor, new Date(NOW.getTime() + 86_400_000));
  assert.equal(stale.ownership?.outcome, "expired");
  assert.deepEqual(stale.character_ids, []);
  await db.prepare("INSERT INTO account_settings VALUES ('organizer_bootstrapped','x')").run();
  assert.equal((await me(deps, actor, NOW)).bootstrap_available, false);
  assert.equal(
    (await me({ ...deps, config: { ...deps.config, ORGANIZER_KEY: undefined } }, actor, NOW)).bootstrap_available,
    false,
  );
  const other = await actorOf(deps, await seedAccount(db, { id: "u3", now: NOW }));
  assert.deepEqual((await me(deps, other, NOW)).association_conflicts, []);
});

const flow = async (deps: AccountsDeps, destination: string | null = null) => {
  const started = await startLogin(deps, { clientAddress: "203.0.113.1", destination }, NOW);
  assert.equal(started.kind, "started");
  if (started.kind !== "started") throw new Error("unreachable");
  return started;
};

const callbackInput = (started: { state: string; browser: string }, patch: Record<string, unknown> = {}) => ({
  state: started.state,
  browser: started.browser,
  denied: false,
  code: "code",
  redirectUri: HOST + "/auth/battlenet/callback",
  previousSession: undefined,
  ...patch,
});

test("login refuses when Battle.net is not configured and rate limits the twenty-first attempt of a window", async () => {
  const unconfigured = await setup({}, { BNET_TOKEN_KEY: "short" });
  assert.deepEqual(await startLogin(unconfigured.deps, { clientAddress: null, destination: null }, NOW), {
    kind: "unconfigured",
  });
  const { deps } = await setup();
  for (let attempt = 1; attempt <= 20; attempt++)
    assert.equal((await startLogin(deps, { clientAddress: "203.0.113.1", destination: null }, NOW)).kind, "started");
  assert.deepEqual(await startLogin(deps, { clientAddress: "203.0.113.1", destination: null }, NOW), {
    kind: "rate_limited",
  });
  assert.equal((await startLogin(deps, { clientAddress: "203.0.113.2", destination: null }, NOW)).kind, "started");
  assert.equal(
    (await startLogin(deps, { clientAddress: "203.0.113.1", destination: null }, new Date(NOW.getTime() + 600_000)))
      .kind,
    "started",
  );
});

test("a successful callback creates the account once, stores sealed tokens, ownership and a replacing session", async () => {
  const { db, deps, value } = await setup();
  const destination = "d".repeat(32);
  const first = await completeLogin(deps, callbackInput(await flow(deps, destination)), NOW);
  assert.equal(first.outcome, "ok");
  assert.equal(first.destination, destination);
  assert.match(first.session ?? "", /^[a-f0-9]{64}$/);
  assert.equal((await value("SELECT COUNT(*) AS n FROM accounts"))?.["n"], 1);
  assert.equal((await value("SELECT display_name FROM accounts"))?.["display_name"], "Tester");
  assert.match(String((await value("SELECT nickname FROM participants"))?.["nickname"]), /^Tester · [0-9a-f]{6}$/);
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_tokens"))?.["n"], 1);
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_preferences"))?.["n"], 1);
  assert.equal((await value("SELECT COUNT(*) AS n FROM ownership_proofs WHERE active=1"))?.["n"], 2);
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_sessions"))?.["n"], 1);

  const second = await completeLogin(
    deps,
    callbackInput(await flow(deps), { previousSession: first.session }),
    new Date(NOW.getTime() + 1000),
  );
  assert.equal(second.destination, null);
  assert.equal((await value("SELECT COUNT(*) AS n FROM accounts"))?.["n"], 1);
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_sessions"))?.["n"], 1);
  assert.ok(db);
});

test("a callback is refused without consuming anything when the state, browser or configuration is wrong", async () => {
  const { deps, value } = await setup();
  const started = await flow(deps);
  for (const patch of [{ state: null }, { state: "x" }, { browser: undefined }, { browser: "b".repeat(64) }])
    assert.deepEqual(await completeLogin(deps, callbackInput(started, patch), NOW), {
      outcome: "invalid_state",
      session: null,
      destination: null,
    });
  assert.equal((await value("SELECT consumed_at FROM oauth_transactions"))?.["consumed_at"], null);
  const expired = await completeLogin(deps, callbackInput(started), new Date(NOW.getTime() + 300_001));
  assert.equal(expired.outcome, "invalid_state");
  const unconfigured = await setup({}, { BLIZZARD_CLIENT_SECRET: undefined });
  assert.equal((await completeLogin(unconfigured.deps, callbackInput(started), NOW)).outcome, "invalid_state");
});

test("a well formed but forged state with the right browser cookie is rejected and spends nothing", async () => {
  const { deps, calls, value } = await setup();
  const started = await flow(deps);
  const forged = { state: "f".repeat(64), browser: started.browser };
  assert.deepEqual(await completeLogin(deps, callbackInput(forged), NOW), {
    outcome: "invalid_state",
    session: null,
    destination: null,
  });
  assert.deepEqual(calls, []);
  assert.equal((await value("SELECT consumed_at FROM oauth_transactions"))?.["consumed_at"], null);
  assert.equal((await completeLogin(deps, callbackInput(started), NOW)).outcome, "ok");
});

test("denial and a missing or oversized code consume the state and keep the proposal destination", async () => {
  const { deps, calls } = await setup();
  const destination = "e".repeat(32);
  assert.deepEqual(await completeLogin(deps, callbackInput(await flow(deps, destination), { denied: true }), NOW), {
    outcome: "denied",
    session: null,
    destination,
  });
  for (const code of [null, "", "x".repeat(4097)])
    assert.equal(
      (await completeLogin(deps, callbackInput(await flow(deps, destination), { code }), NOW)).outcome,
      "invalid_code",
    );
  assert.deepEqual(calls, []);
  const used = await flow(deps);
  await completeLogin(deps, callbackInput(used), NOW);
  assert.equal((await completeLogin(deps, callbackInput(used), NOW)).outcome, "invalid_state");
});

test("a disabled account is told so without tokens, ownership or a session", async () => {
  const { db, deps, calls, value } = await setup();
  const destination = "f".repeat(32);
  await completeLogin(deps, callbackInput(await flow(deps)), NOW);
  await db.prepare("UPDATE accounts SET disabled_at=?").bind(NOW.toISOString()).run();
  await db.prepare("DELETE FROM account_sessions").run();
  calls.length = 0;
  const result = await completeLogin(deps, callbackInput(await flow(deps, destination)), NOW);
  assert.deepEqual(result, { outcome: "disabled", session: null, destination: null });
  assert.deepEqual(calls, ["token:authorization_code", "userinfo"]);
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_sessions"))?.["n"], 0);
});

test("each failing stage maps to its outcome and stores a diagnostic without tokens or codes", async () => {
  const cases: [string, Partial<Script>, string, Record<string, unknown>][] = [
    [
      "token rejected",
      { token: () => new Response("", { status: 400 }) },
      "failed_token_exchange_400",
      { reason: "stage_failure" },
    ],
    [
      "token not json",
      { token: () => new Response("<html>") },
      "failed_token_exchange_200",
      { reason: "token_not_json" },
    ],
    [
      "token shape",
      { token: () => Response.json({ access_token: 5, error: "x" }) },
      "failed_token_exchange_200",
      { reason: "token_shape", token_shape: { access_type: "number", expires_type: "undefined", error_present: true } },
    ],
    ["userinfo rejected", { userinfo: () => new Response("", { status: 401 }) }, "failed_userinfo_401", {}],
    [
      "no subject",
      { userinfo: () => Response.json({ id: 7 }) },
      "failed_identity_shape",
      { identity_shape: { sub_type: "undefined", id_type: "number" } },
    ],
    [
      "subject too long",
      { userinfo: () => Response.json({ sub: "s".repeat(256) }) },
      "failed_identity_shape",
      { identity_shape: { sub_type: "string", id_type: "undefined" } },
    ],
    ["userinfo is null", { userinfo: () => Response.json(null) }, "failed_identity_shape", { identity_shape: null }],
    [
      "network",
      {
        userinfo: () => {
          throw Object.assign(new Error("offline"), { status: 503 });
        },
      },
      "failed_userinfo",
      {},
    ],
  ];
  for (const [name, script, outcome, expected] of cases) {
    const { deps, value } = await setup(script);
    const result = await completeLogin(deps, callbackInput(await flow(deps)), NOW);
    assert.equal(result.outcome, outcome, name);
    assert.equal(result.session, null, name);
    const stored = JSON.parse(
      String((await value("SELECT value FROM account_settings WHERE key='oauth_last_failure'"))?.["value"]),
    );
    assert.deepEqual(stored, { ...stored, ...expected }, name);
    assert.equal(stored.observed_at, NOW.toISOString(), name);
    assert.ok(!JSON.stringify(stored).includes("code"), name);
  }
});

test("a failure to store the diagnostic does not change the outcome", async () => {
  const { deps } = await setup({ token: () => new Response("", { status: 500 }) });
  const failing = {
    ...deps,
    repository: {
      ...deps.repository,
      recordOAuthFailure: () => Promise.reject(new Error("db down")),
    },
  };
  assert.equal(
    (await completeLogin(failing, callbackInput(await flow(deps)), NOW)).outcome,
    "failed_token_exchange_500",
  );
});

test("a lost race on account creation reuses the account created by the other request", async () => {
  const { deps, value } = await setup();
  const raced = {
    ...deps,
    repository: {
      ...deps.repository,
      createAccount: async (entry: Parameters<AccountsDeps["repository"]["createAccount"]>[0]) => {
        await deps.repository.createAccount(entry);
        throw new Error("UNIQUE constraint failed");
      },
    },
  };
  assert.equal((await completeLogin(raced, callbackInput(await flow(deps)), NOW)).outcome, "ok");
  assert.equal((await value("SELECT COUNT(*) AS n FROM accounts"))?.["n"], 1);
});

test("an account creation that fails and finds no account is a failure of the account store stage", async () => {
  const { deps } = await setup();
  const broken = {
    ...deps,
    repository: { ...deps.repository, createAccount: () => Promise.reject(new Error("db down")) },
  };
  assert.equal((await completeLogin(broken, callbackInput(await flow(deps)), NOW)).outcome, "failed_account_store");
});

test("roles can be granted to enabled accounts and the last organizer cannot be removed", async () => {
  const { db, deps, value } = await setup();
  await seedAccount(db, { id: "boss", organizer: true, now: NOW });
  await seedAccount(db, { id: "u1", now: NOW });
  await seedAccount(db, { id: "off", now: NOW });
  await db.prepare("UPDATE accounts SET disabled_at=? WHERE id=?").bind(NOW.toISOString(), "acct-off").run();
  await changeRole(deps, { account_id: "acct-off", role: "organizer" });
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_roles"))?.["n"], 1);
  await changeRole(deps, { account_id: "acct-u1", role: "organizer" });
  await changeRole(deps, { account_id: "acct-u1", role: "organizer" });
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_roles"))?.["n"], 2);
  await changeRole(deps, { account_id: "acct-boss", role: "member" });
  assert.deepEqual(await changeRole(deps, { account_id: "acct-u1", role: "member" }).catch(status), [
    409,
    "Deve rimanere almeno un organizzatore.",
  ]);
  await changeRole(deps, { account_id: "acct-unknown", role: "member" });
  assert.deepEqual(await changeRole(deps, { account_id: 1, role: "member" }).catch(status), [400, "Ruolo non valido."]);
  assert.deepEqual(await changeRole(deps, { account_id: "x", role: "chief" }).catch(status), [
    400,
    "Ruolo non valido.",
  ]);
});

test("linking an old participant needs every old character proven and refuses to overwrite bookings", async () => {
  const { db, deps, value } = await setup();
  const user = await seedAccount(db, { id: "u1", now: NOW });
  const actor = await actorOf(deps, user);
  const invite = "legacy-invite";
  await db
    .prepare("INSERT INTO participants VALUES (?,?,?,?)")
    .bind("old", "Old", await deps.crypto.sha256(invite), NOW.toISOString())
    .run();
  const link = (patch: Record<string, unknown> = {}) => linkLegacyParticipant(deps, actor, { invite, ...patch }, NOW);
  assert.deepEqual(await link({ invite: 5 }).catch(status), [400, "Invito precedente non valido."]);
  assert.deepEqual(await link({ invite: "x".repeat(513) }).catch(status), [400, "Invito precedente non valido."]);
  assert.deepEqual(await link({ invite: "unknown" }).catch(status), [403, "Collegamento precedente non verificato."]);
  const unverified = [
    403,
    "Non tutti i personaggi del profilo precedente sono verificati da Battle.net. Nessun record è stato trasferito.",
  ];
  assert.deepEqual(await link().catch(status), unverified);
  await db.prepare("INSERT INTO participant_characters VALUES ('old','9')").run();
  assert.deepEqual(await link().catch(status), unverified);
  await db
    .prepare("INSERT INTO ownership_proofs VALUES (?,?,?,?,1)")
    .bind("acct-u1", "9", NOW.toISOString(), new Date(NOW.getTime() + 86_400_000).toISOString())
    .run();
  await db
    .prepare("INSERT INTO groups VALUES ('s',?,'d',?,1,0,?)")
    .bind(NOW.toISOString(), "u1", NOW.toISOString())
    .run();
  assert.deepEqual(await link().catch(status), [
    409,
    "Collegamento in conflitto con dati esistenti. Nessuna prenotazione è stata sovrascritta.",
  ]);
  assert.equal((await value("SELECT COUNT(*) AS n FROM participants WHERE id='u1'"))?.["n"], 1);
  await db.prepare("DELETE FROM groups").run();
  await link();
  assert.equal((await value("SELECT participant_id FROM accounts WHERE id='acct-u1'"))?.["participant_id"], "old");
  assert.equal((await value("SELECT COUNT(*) AS n FROM participants WHERE id='u1'"))?.["n"], 0);
  assert.notEqual(
    (await value("SELECT token_hash FROM participants WHERE id='old'"))?.["token_hash"],
    await deps.crypto.sha256(invite),
  );
  assert.deepEqual(await link().catch(status), [403, "Collegamento precedente non verificato."]);
});

test("cleanup removes only what is past its retention", async () => {
  const { db, deps, value } = await setup();
  await seedAccount(db, { id: "u1", characterIds: ["1"], now: NOW });
  await rememberTokens(deps, account, { access_token: "a", expires_in: 1 }, NOW);
  await db
    .prepare("INSERT INTO auth_rate VALUES ('k',1,?)")
    .bind(new Date(NOW.getTime() - 1).toISOString())
    .run();
  await db
    .prepare("INSERT INTO oauth_transactions VALUES ('s','b',?,?,NULL)")
    .bind(NOW.toISOString(), new Date(NOW.getTime() - 86_400_001).toISOString())
    .run();
  await cleanupAccounts(deps, NOW);
  assert.equal((await value("SELECT COUNT(*) AS n FROM auth_rate"))?.["n"], 0);
  assert.equal((await value("SELECT COUNT(*) AS n FROM oauth_transactions"))?.["n"], 0);
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_tokens"))?.["n"], 1);
  await cleanupAccounts(deps, new Date(NOW.getTime() + 31 * 86_400_000));
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_tokens"))?.["n"], 0);
  assert.equal((await value("SELECT COUNT(*) AS n FROM ownership_proofs"))?.["n"], 0);
  assert.equal((await value("SELECT COUNT(*) AS n FROM account_sessions"))?.["n"], 0);
  assert.equal((await value("SELECT COUNT(*) AS n FROM accounts"))?.["n"], 1);
});
