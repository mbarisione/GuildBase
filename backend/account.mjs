import { backendConfig, rosterURL, accountConfigured } from "./config.mjs";
// Battle.net is the identity authority. GuildBase sessions are first-party,
// opaque HttpOnly cookies; Blizzard tokens never enter frontend responses.
const ISSUER = "https://oauth.battle.net";
const PROFILE = "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US";
const SESSION = "__Host-guildbase-session",
  FLOW = "__Host-guildbase-oauth";
const DAY = 86400000;
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
const sha = async (value) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
const error = (status, message, upstream_status) => {
  throw Object.assign(new Error(message), { status, upstream_status });
};
const reply = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
const cookie = (name, value, age) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
function cookies(request) {
  return Object.fromEntries(
    (request.headers.get("Cookie") || "")
      .split(";")
      .map((v) => v.trim().split("="))
      .filter((p) => p.length === 2),
  );
}
function configured(env) {
  return accountConfigured(env);
}

function proposalDestination(request) {
  const value = new URL(request.url).searchParams.get("proposal");
  return /^[a-f0-9-]{32,36}$/.test(value || "") ? value : null;
}
function provider(env) {
  return env.TEST_BNET_FETCH || fetch;
}
async function sealed(env, accountId, kind, value, decrypt = false) {
  const key = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(env.BNET_TOKEN_KEY.match(/../g), (b) => parseInt(b, 16)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const aad = new TextEncoder().encode(`${accountId}|${kind}|1`);
  const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  if (decrypt) {
    const [iv, body] = value.split(".").map((s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
    return new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad }, key, body),
    );
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return (
    b64(iv) +
    "." +
    b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, new TextEncoder().encode(value)))
  );
}
async function safeFetch(env, url, options) {
  try {
    return await provider(env)(url, { ...options, redirect: "manual", signal: AbortSignal.timeout(15000) });
  } catch (cause) {
    throw Object.assign(new Error("Battle.net non è raggiungibile. Riprova tra poco."), {
      status: 503,
      diagnostic_reason: "provider_network",
      exception_type: ["TypeError", "TimeoutError", "AbortError"].includes(cause?.name) ? cause.name : "Error",
    });
  }
}
async function tokenRequest(env, params) {
  const response = await safeFetch(env, ISSUER + "/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(env.BLIZZARD_CLIENT_ID + ":" + env.BLIZZARD_CLIENT_SECRET),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params).toString(),
  });
  if (!response.ok) error(502, "Battle.net non ha accettato lo scambio di autorizzazione.", response.status);
  let data;
  try {
    data = await response.json();
  } catch (_) {
    throw Object.assign(new Error("Risposta di autorizzazione non valida."), {
      status: 502,
      upstream_status: response.status,
      diagnostic_reason: "token_not_json",
    });
  }
  if (typeof data.access_token !== "string" || !data.access_token || data.error)
    throw Object.assign(new Error("Token Battle.net non valido."), {
      status: 502,
      upstream_status: response.status,
      diagnostic_reason: "token_shape",
      token_shape: {
        access_type: typeof data.access_token,
        expires_type: typeof data.expires_in,
        error_present: !!data.error,
      },
    });
  const lifetime = Number(data.expires_in);
  // OAuth expires_in is optional. Unknown lifetime gets a short local cache
  // window; userinfo still verifies the token before any account is created.
  data.expires_in = Number.isFinite(lifetime) && lifetime > 0 ? lifetime : 300;
  if (typeof data.scope === "string" && !data.scope.split(/\s+/).includes("wow.profile"))
    data.ownership_scope_missing = true;
  return data;
}
function currentRoster(data) {
  if (
    !Array.isArray(data.members) ||
    !data.last_success_at ||
    !Number.isFinite(Date.parse(data.last_success_at)) ||
    Date.now() - Date.parse(data.last_success_at) > 30 * DAY
  )
    error(503, "Roster non aggiornato per verificare le associazioni.");
  return {
    ...data,
    members: data.members.filter(
      (m) => m.freshness?.roster && Date.parse(m.freshness.roster) === Date.parse(data.last_success_at),
    ),
  };
}
async function gameRoster(env) {
  env = backendConfig(env, "account");
  if (env.TEST_ROSTER) return env.TEST_ROSTER;
  const r = await fetch(rosterURL(env), {
    cf: { cacheTtl: 60 },
  });
  if (!r.ok) error(503, "Roster non disponibile per verificare le associazioni.");
  const data = await r.json();
  return currentRoster(data);
}
async function status(env, id, outcome, http, now, message, counts = {}) {
  const valid = ["ok", "empty", "partial"].includes(outcome);
  await env.DB.prepare(
    `INSERT INTO ownership_status VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET outcome=excluded.outcome,http_status=excluded.http_status,observed_at=excluded.observed_at,last_valid_at=CASE WHEN ? THEN excluded.last_valid_at ELSE ownership_status.last_valid_at END,character_count=excluded.character_count,guild_count=excluded.guild_count,message=excluded.message`,
  )
    .bind(
      id,
      outcome,
      PROFILE,
      http,
      now.toISOString(),
      valid ? now.toISOString() : null,
      counts.total ?? null,
      counts.guild ?? null,
      message,
      valid ? 1 : 0,
    )
    .run();
}
async function discover(env, account, access, now = new Date(), missingScope = false) {
  if (missingScope) {
    await status(
      env,
      account.id,
      "unavailable",
      null,
      now,
      "Accesso riuscito, ma il consenso wow.profile non è disponibile.",
    );
    return;
  }
  let response;
  try {
    response = await safeFetch(env, PROFILE, {
      headers: { Authorization: "Bearer " + access, Accept: "application/json" },
    });
  } catch (_) {
    await status(env, account.id, "failed", null, now, "Identità verificata; richiesta dei personaggi non riuscita.");
    return;
  }
  if (!response.ok) {
    await status(
      env,
      account.id,
      "failed",
      response.status,
      now,
      `Identità verificata; il profilo account Forever EU ha risposto HTTP ${response.status}.`,
    );
    return;
  }
  let data;
  try {
    data = await response.json();
  } catch (_) {
    await status(
      env,
      account.id,
      "unavailable",
      response.status,
      now,
      "Identità verificata; risposta del profilo account non valida.",
    );
    return;
  }
  if (!Array.isArray(data.wow_accounts) || data.wow_accounts.some((a) => !a || typeof a !== "object")) {
    await status(
      env,
      account.id,
      "unavailable",
      response.status,
      now,
      "Identità verificata; il profilo Forever non espone un elenco di account utilizzabile.",
    );
    return;
  }
  const self = data._links?.self?.href;
  if (self) {
    try {
      const u = new URL(self);
      if (u.origin !== "https://eu.api.blizzard.com" || u.searchParams.get("namespace") !== "profile-forever-eu")
        throw Error();
    } catch (_) {
      await status(
        env,
        account.id,
        "unavailable",
        response.status,
        now,
        "La risposta non conferma il namespace Forever EU. Nessuna proprietà è stata attribuita.",
      );
      return;
    }
  }
  const complete = data.wow_accounts.every((a) => Array.isArray(a.characters));
  const characters = data.wow_accounts.flatMap((a) => (Array.isArray(a.characters) ? a.characters : []));
  if (characters.some((c) => !c || !["string", "number"].includes(typeof c.id) || !String(c.id).match(/^\d+$/))) {
    await status(
      env,
      account.id,
      "unavailable",
      response.status,
      now,
      "Identità verificata; identificatori dei personaggi non validi nella risposta Forever.",
    );
    return;
  }
  let roster;
  try {
    roster = await gameRoster(env);
  } catch (_) {
    await status(
      env,
      account.id,
      "failed",
      response.status,
      now,
      "Identità verificata; roster non disponibile per confrontare gli identificatori.",
    );
    return;
  }
  const guild = new Set(roster.members.map((m) => String(m.id))),
    ids = [...new Set(characters.map((c) => String(c.id)).filter((id) => guild.has(id)))];
  const until = new Date(now.getTime() + DAY).toISOString(),
    queries = [];
  if (complete)
    queries.push(env.DB.prepare("UPDATE ownership_proofs SET active=0 WHERE account_id=?").bind(account.id));
  for (const id of ids) {
    queries.push(
      env.DB.prepare(
        `INSERT INTO ownership_proofs VALUES (?,?,?,?,1) ON CONFLICT(account_id,character_id) DO UPDATE SET verified_at=excluded.verified_at,expires_at=excluded.expires_at,active=1`,
      ).bind(account.id, id, now.toISOString(), until),
    );
    // Never steal an existing association, even when a new account proves ownership.
    // Existing participants/bookings must be linked explicitly, without data loss.
    queries.push(
      env.DB.prepare("INSERT OR IGNORE INTO participant_characters SELECT ?,?").bind(account.participant_id, id),
    );
  }
  if (queries.length) await env.DB.batch(queries);
  await status(
    env,
    account.id,
    complete ? (characters.length ? "ok" : "empty") : "partial",
    response.status,
    now,
    complete
      ? ids.length
        ? "Proprietà verificata tramite il profilo account Forever EU."
        : "Accesso riuscito; nessun personaggio verificato del roster in questa risposta."
      : "Risposta Forever incompleta: verificate solo le corrispondenze esplicite.",
    { total: characters.length, guild: ids.length },
  );
}
async function rememberTokens(env, account, data, now, keepStored = false) {
  const access = await sealed(env, account.id, "access", data.access_token),
    refresh = data.refresh_token ? await sealed(env, account.id, "refresh", data.refresh_token) : null;
  await env.DB.prepare(
    "INSERT INTO account_tokens VALUES (?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET access_cipher=excluded.access_cipher,refresh_cipher=excluded.refresh_cipher,expires_at=excluded.expires_at,stored_at=CASE WHEN ? THEN account_tokens.stored_at ELSE excluded.stored_at END",
  )
    .bind(
      account.id,
      access,
      refresh,
      new Date(now.getTime() + Math.min(data.expires_in, 30 * 86400) * 1000).toISOString(),
      now.toISOString(),
      keepStored ? 1 : 0,
    )
    .run();
}
async function refreshOwnership(env, actor, now = new Date()) {
  const old = await env.DB.prepare("SELECT * FROM ownership_status WHERE account_id=?").bind(actor.account_id).first();
  if (
    old &&
    (Date.parse(old.observed_at) > now.getTime() - 300000 ||
      (Date.parse(old.observed_at) > now.getTime() - 3600000 && ["ok", "empty", "partial"].includes(old.outcome)))
  )
    return;
  const stored = await env.DB.prepare("SELECT * FROM account_tokens WHERE account_id=?").bind(actor.account_id).first();
  if (!stored) return;
  try {
    let access;
    if (stored.expires_at > now.toISOString())
      access = await sealed(env, actor.account_id, "access", stored.access_cipher, true);
    else if (stored.refresh_cipher) {
      const refresh = await sealed(env, actor.account_id, "refresh", stored.refresh_cipher, true);
      const data = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: refresh });
      if (!data.refresh_token) data.refresh_token = refresh;
      await rememberTokens(env, { id: actor.account_id }, data, now, true);
      access = data.access_token;
    } else return;
    await discover(env, { id: actor.account_id, participant_id: actor.id }, access, now);
  } catch (_) {
    await status(
      env,
      actor.account_id,
      "failed",
      null,
      now,
      "Ricollega Battle.net per aggiornare la verifica dei personaggi.",
    );
  }
}
async function session(request, env, now = new Date()) {
  const raw = cookies(request)[SESSION];
  if (!/^[a-f0-9]{64}$/.test(raw || "")) return null;
  const result = await env.DB.prepare(
    `SELECT s.*,a.participant_id,a.subject,a.display_name,a.disabled_at,p.nickname,EXISTS(SELECT 1 FROM account_roles r WHERE r.account_id=a.id) AS organizer FROM account_sessions s JOIN accounts a ON a.id=s.account_id JOIN participants p ON p.id=a.participant_id WHERE s.token_hash=? AND s.expires_at>?`,
  )
    .bind(await sha(raw), now.toISOString())
    .first();
  if (!result || result.disabled_at) return null;
  return {
    ...result,
    organizer: env.ORGANIZERS_ENABLED === "true" && !!result.organizer,
    session_id: result.id,
    id: result.participant_id,
  };
}
function csrf(request, actor) {
  if (
    request.headers.get("Origin") !== new URL(request.url).origin ||
    request.headers.get("X-GuildBase-CSRF") !== actor.csrf_token
  )
    error(403, "Richiesta non verificata. Ricarica la pagina dell’account.");
}
async function authorize(request, env, now = new Date(), admin = false) {
  const actor = await session(request, env, now);
  if (!actor) error(401, "Accedi con Battle.net per continuare.");
  if (admin && !actor.organizer) error(403, "Questa operazione richiede il ruolo organizzatore.");
  if (request.method !== "GET") csrf(request, actor);
  return actor;
}
async function owned(env, actor, now = new Date()) {
  const rows = (
    await env.DB.prepare(
      `SELECT o.character_id FROM ownership_proofs o JOIN participant_characters p ON p.character_id=o.character_id AND p.participant_id=? WHERE o.account_id=? AND o.active=1 AND o.expires_at>?`,
    )
      .bind(actor.id, actor.account_id, now.toISOString())
      .all()
  ).results;
  const roster = await gameRoster(env),
    ids = new Set(roster.members.map((m) => String(m.id)));
  return rows.map((r) => r.character_id).filter((id) => ids.has(id));
}
async function assertOwned(env, actor, id, now = new Date()) {
  await refreshOwnership(env, actor, now);
  if (!(await owned(env, actor, now)).includes(id))
    error(
      403,
      "Personaggio non verificato per questo account. Aggiorna il collegamento Battle.net o risolvi l’associazione precedente.",
    );
}
async function me(env, actor, now) {
  const ids = await owned(env, actor, now),
    preferences = await env.DB.prepare("SELECT * FROM account_preferences WHERE account_id=?")
      .bind(actor.account_id)
      .first();
  const selected = JSON.parse(preferences?.selected_ids || "[]").filter((id) => ids.includes(id));
  const ownership = await env.DB.prepare(
    "SELECT outcome,endpoint,http_status,observed_at,last_valid_at,character_count,guild_count,message FROM ownership_status WHERE account_id=?",
  )
    .bind(actor.account_id)
    .first();
  if (ownership?.last_valid_at && Date.parse(ownership.last_valid_at) <= now.getTime() - DAY) {
    ownership.outcome = "expired";
    ownership.message = "La verifica della proprietà è scaduta. Ricollega Battle.net prima di prenotare.";
  }
  const conflicts = (
    await env.DB.prepare(
      `SELECT o.character_id FROM ownership_proofs o JOIN participant_characters p ON p.character_id=o.character_id WHERE o.account_id=? AND o.active=1 AND o.expires_at>? AND p.participant_id<>?`,
    )
      .bind(actor.account_id, now.toISOString(), actor.id)
      .all()
  ).results.map((r) => r.character_id);
  return {
    id: actor.id,
    account_id: actor.account_id,
    nickname: actor.nickname,
    display_name: actor.display_name,
    subject: actor.subject,
    organizer: !!actor.organizer,
    character_ids: ids,
    csrf_token: actor.csrf_token,
    session_expires_at: actor.expires_at,
    preferences: {
      ids: selected,
      mainId: selected.includes(preferences?.main_id) ? preferences.main_id : null,
      dismissed: !!preferences?.dismissed,
      version: preferences?.version || 0,
    },
    ownership,
    association_conflicts: conflicts,
    bootstrap_available:
      env.ORGANIZERS_ENABLED === "true" &&
      !!env.ORGANIZER_KEY &&
      !(await env.DB.prepare("SELECT 1 FROM account_settings WHERE key='organizer_bootstrapped'").first()),
  };
}
async function login(request, env, now) {
  if (!configured(env)) return reply({ error: "Accesso Battle.net non ancora configurato." }, 503);
  const rateKey = await sha(
    (request.headers.get("CF-Connecting-IP") || "local") + "|" + Math.floor(now.getTime() / 600000),
  );
  const rate = await env.DB.prepare(
    "INSERT INTO auth_rate VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
  )
    .bind(rateKey, new Date(now.getTime() + 600000).toISOString())
    .first();
  if (rate.count > 20) return reply({ error: "Troppi tentativi di accesso. Riprova tra qualche minuto." }, 429);
  const state = random(),
    browser = random();
  await env.DB.prepare("INSERT INTO oauth_transactions VALUES (?,?,?,?,NULL)")
    .bind(await sha(state), await sha(browser), now.toISOString(), new Date(now.getTime() + 300000).toISOString())
    .run();
  const destination = proposalDestination(request);
  if (destination)
    await env.DB.prepare("INSERT INTO oauth_destinations VALUES (?,?)")
      .bind(await sha(state), destination)
      .run();
  const url = new URL(ISSUER + "/authorize");
  for (const [k, v] of Object.entries({
    client_id: env.BLIZZARD_CLIENT_ID,
    redirect_uri: new URL("/auth/battlenet/callback", request.url).href,
    response_type: "code",
    scope: "openid wow.profile",
    state,
  }))
    url.searchParams.set(k, v);
  return new Response(null, {
    status: 302,
    headers: {
      Location: url.href,
      "Set-Cookie": cookie(FLOW, browser, 300),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
function outcome(request, value, sessionValue, destination) {
  const route =
    destination && value === "ok"
      ? "calendar?proposal=" + destination
      : "account?login=" + value + (destination ? "&proposal=" + destination : "");
  const response = new Response(null, {
    status: 303,
    headers: {
      Location: new URL("/app/#" + route, request.url).href,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
  response.headers.append("Set-Cookie", cookie(FLOW, "", 0));
  if (sessionValue) response.headers.append("Set-Cookie", cookie(SESSION, sessionValue, 30 * 86400));
  return response;
}
async function callback(request, env, now) {
  const url = new URL(request.url),
    state = url.searchParams.get("state"),
    browser = cookies(request)[FLOW];
  if (!configured(env) || !/^[a-f0-9]{64}$/.test(state || "") || !/^[a-f0-9]{64}$/.test(browser || ""))
    return outcome(request, "invalid_state");
  const consumed = await env.DB.prepare(
    "UPDATE oauth_transactions SET consumed_at=? WHERE state_hash=? AND browser_hash=? AND consumed_at IS NULL AND expires_at>? RETURNING state_hash",
  )
    .bind(now.toISOString(), await sha(state), await sha(browser), now.toISOString())
    .first();
  if (!consumed) return outcome(request, "invalid_state");
  const destination = (
    await env.DB.prepare("SELECT proposal_id FROM oauth_destinations WHERE state_hash=?")
      .bind(consumed.state_hash)
      .first()
  )?.proposal_id;
  if (url.searchParams.get("error")) return outcome(request, "denied", null, destination);
  const code = url.searchParams.get("code");
  if (!code || code.length > 4096) return outcome(request, "invalid_code", null, destination);
  let phase = "token_exchange",
    identityShape = null;
  try {
    const tokens = await tokenRequest(env, {
      grant_type: "authorization_code",
      code,
      redirect_uri: new URL("/auth/battlenet/callback", request.url).href,
    });
    phase = "userinfo";
    const response = await safeFetch(env, ISSUER + "/userinfo", {
      headers: { Authorization: "Bearer " + tokens.access_token },
    });
    if (!response.ok) error(502, "Identità non verificata.", response.status);
    const identity = await response.json();
    phase = "identity_shape";
    identityShape = { sub_type: typeof identity.sub, id_type: typeof identity.id };
    if (typeof identity.sub !== "string" || !identity.sub || identity.sub.length > 255)
      error(502, "Identificatore stabile Battle.net assente.");
    phase = "account_store";
    let account = await env.DB.prepare("SELECT * FROM accounts WHERE issuer=? AND subject=?")
      .bind(ISSUER, identity.sub)
      .first();
    const display =
      typeof identity.battletag === "string" ? identity.battletag.split("#")[0].slice(0, 30) : "Giocatore";
    if (!account) {
      const id = crypto.randomUUID(),
        pid = crypto.randomUUID();
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO participants VALUES (?,?,?,?)").bind(
            pid,
            display + " · " + pid.slice(0, 6),
            await sha(random()),
            now.toISOString(),
          ),
          env.DB.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?,NULL)").bind(
            id,
            ISSUER,
            identity.sub,
            pid,
            display,
            now.toISOString(),
            now.toISOString(),
          ),
          env.DB.prepare("INSERT INTO account_preferences(account_id) VALUES (?)").bind(id),
        ]);
      } catch (_) {
        account = await env.DB.prepare("SELECT * FROM accounts WHERE issuer=? AND subject=?")
          .bind(ISSUER, identity.sub)
          .first();
        if (!account) throw Error("Account creation failed");
      }
      if (!account) account = { id, participant_id: pid, subject: identity.sub };
    }
    if (account.disabled_at) return outcome(request, "disabled");
    await env.DB.prepare("UPDATE accounts SET last_login_at=?,display_name=? WHERE id=?")
      .bind(now.toISOString(), display, account.id)
      .run();
    phase = "token_store";
    await rememberTokens(env, account, tokens, now);
    phase = "ownership";
    await discover(env, account, tokens.access_token, now, tokens.ownership_scope_missing);
    const value = random(),
      old = cookies(request)[SESSION],
      queries = [];
    if (old) queries.push(env.DB.prepare("DELETE FROM account_sessions WHERE token_hash=?").bind(await sha(old)));
    queries.push(
      env.DB.prepare("INSERT INTO account_sessions VALUES (?,?,?,?,?,?)").bind(
        await sha(value),
        crypto.randomUUID(),
        account.id,
        random(),
        now.toISOString(),
        new Date(now.getTime() + 30 * DAY).toISOString(),
      ),
    );
    phase = "session_store";
    await env.DB.batch(queries);
    return outcome(request, "ok", value, destination);
  } catch (cause) {
    const diagnostic = {
      stage: phase,
      http_status: Number.isInteger(cause.upstream_status) ? cause.upstream_status : null,
      reason: cause.diagnostic_reason || "stage_failure",
      exception_type: cause.exception_type || null,
      token_shape: cause.token_shape || null,
      identity_shape: identityShape,
      observed_at: now.toISOString(),
    };
    try {
      await env.DB.prepare(
        "INSERT INTO account_settings VALUES ('oauth_last_failure',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
        .bind(JSON.stringify(diagnostic))
        .run();
    } catch (_) {}
    return outcome(
      request,
      "failed_" + phase + (diagnostic.http_status ? "_" + diagnostic.http_status : ""),
      null,
      destination,
    );
  }
}
async function cleanup(env, now = new Date()) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM oauth_transactions WHERE expires_at<?").bind(
      new Date(now.getTime() - DAY).toISOString(),
    ),
    env.DB.prepare("DELETE FROM account_sessions WHERE expires_at<?").bind(now.toISOString()),
    env.DB.prepare("DELETE FROM auth_rate WHERE expires_at<?").bind(now.toISOString()),
    env.DB.prepare("DELETE FROM account_tokens WHERE (expires_at<? AND refresh_cipher IS NULL) OR stored_at<?").bind(
      now.toISOString(),
      new Date(now.getTime() - 30 * DAY).toISOString(),
    ),
    env.DB.prepare("DELETE FROM ownership_proofs WHERE verified_at<?").bind(
      new Date(now.getTime() - 30 * DAY).toISOString(),
    ),
  ]);
}
async function route(request, env, now = new Date()) {
  env = backendConfig(env, "account");
  const path = new URL(request.url).pathname;
  if (path === "/auth/status" && request.method === "GET")
    return reply({ configured: configured(env), account_app: "/app/", login: "/auth/login" });
  if (path === "/auth/login" && request.method === "GET") return login(request, env, now);
  if (path === "/auth/entry" && request.method === "GET")
    return (await session(request, env, now))
      ? Response.redirect(
          new URL(
            "/app/#" + (proposalDestination(request) ? "calendar?proposal=" + proposalDestination(request) : "home"),
            request.url,
          ),
          303,
        )
      : login(request, env, now);
  if (path === "/auth/battlenet/callback" && request.method === "GET") return callback(request, env, now);
  if (!path.startsWith("/account/") && path !== "/auth/logout") return null;
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin)
    error(403, "Apri il tuo account sul dominio personale GuildBase.");
  if (
    (path.startsWith("/account/admin/") || path === "/account/bootstrap-organizer") &&
    env.ORGANIZERS_ENABLED !== "true"
  )
    error(403, "Non sono previsti organizzatori. Chi propone un gruppo ne gestisce la proposta.");
  if (path === "/account/session" && request.method === "GET") {
    const current = await session(request, env, now);
    return reply(current ? { authenticated: true, ...(await me(env, current, now)) } : { authenticated: false });
  }
  const actor = await authorize(request, env, now, path.startsWith("/account/admin/"));
  if (path === "/account/me" && request.method === "GET") return reply(await me(env, actor, now));
  if (path === "/account/admin/accounts" && request.method === "GET")
    return reply({
      accounts: (
        await env.DB.prepare(
          "SELECT a.id,a.subject,a.display_name,p.nickname,EXISTS(SELECT 1 FROM account_roles r WHERE r.account_id=a.id) AS organizer FROM accounts a JOIN participants p ON p.id=a.participant_id",
        ).all()
      ).results,
    });
  if (request.method !== "POST") error(405, "Metodo non supportato.");
  if (path === "/auth/logout" || path === "/account/logout-all") {
    await env.DB.prepare(
      path === "/auth/logout"
        ? "DELETE FROM account_sessions WHERE token_hash=?"
        : "DELETE FROM account_sessions WHERE account_id=?",
    )
      .bind(path === "/auth/logout" ? actor.token_hash : actor.account_id)
      .run();
    return reply({ ok: true }, 200, { "Set-Cookie": cookie(SESSION, "", 0) });
  }
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 8192) error(413, "Richiesta troppo grande.");
    body = JSON.parse(raw);
  } catch (_) {
    error(400, "Richiesta non valida.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) error(400, "Richiesta non valida.");
  if (path === "/account/preferences") {
    if (!Array.isArray(body.ids)) error(400, "Preferenze non valide.");
    const ids = [...new Set(body.ids)];
    if (
      ids.length > 30 ||
      ids.some((id) => typeof id !== "string") ||
      !Number.isInteger(body.version) ||
      typeof body.dismissed !== "boolean" ||
      (body.mainId !== null && body.mainId !== undefined && !ids.includes(body.mainId))
    )
      error(400, "Preferenze non valide.");
    const allowed = await owned(env, actor, now);
    if (ids.some((id) => !allowed.includes(id)))
      error(403, "Seleziona solo personaggi di proprietà verificata nella gilda.");
    const updated = await env.DB.prepare(
      "UPDATE account_preferences SET selected_ids=?,main_id=?,dismissed=?,version=version+1 WHERE account_id=? AND version=? RETURNING version",
    )
      .bind(JSON.stringify(ids), body.mainId || null, body.dismissed ? 1 : 0, actor.account_id, body.version)
      .first();
    if (!updated) error(409, "Preferenze modificate su un altro dispositivo. Aggiorna prima di riprovare.");
    return reply(await me(env, actor, now));
  }
  if (path === "/account/bootstrap-organizer") {
    if (!env.ORGANIZER_KEY || typeof body.key !== "string" || (await sha(body.key)) !== (await sha(env.ORGANIZER_KEY)))
      error(403, "Conferma organizzatore non valida.");
    if (Date.parse(actor.created_at) < now.getTime() - 900000)
      error(403, "Accedi nuovamente prima di confermare il ruolo.");
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO account_settings VALUES ('organizer_bootstrapped',?)").bind(actor.account_id),
        env.DB.prepare("INSERT INTO account_roles VALUES (?,?)").bind(actor.account_id, "organizer"),
        env.DB.prepare("INSERT INTO audit VALUES (?,?,?,?,?)").bind(
          crypto.randomUUID(),
          actor.id,
          "organizer_bootstrap",
          actor.account_id,
          now.toISOString(),
        ),
      ]);
    } catch (_) {
      error(409, "Organizzatore già configurato. Rivolgiti a un organizzatore verificato.");
    }
    return reply({ ok: true });
  }
  if (path === "/account/link-legacy") {
    if (typeof body.invite !== "string" || body.invite.length > 512) error(400, "Invito precedente non valido.");
    const old = await env.DB.prepare("SELECT id FROM participants WHERE token_hash=?")
      .bind(await sha(body.invite))
      .first();
    if (!old || old.id === actor.id) error(403, "Collegamento precedente non verificato.");
    const legacy = (
      await env.DB.prepare("SELECT character_id FROM participant_characters WHERE participant_id=?").bind(old.id).all()
    ).results.map((r) => r.character_id);
    const proofs = (
      await env.DB.prepare("SELECT character_id FROM ownership_proofs WHERE account_id=? AND active=1 AND expires_at>?")
        .bind(actor.account_id, now.toISOString())
        .all()
    ).results.map((r) => r.character_id);
    if (!legacy.length || legacy.some((id) => !proofs.includes(id)))
      error(
        403,
        "Non tutti i personaggi del profilo precedente sono verificati da Battle.net. Nessun record è stato trasferito.",
      );
    const guards = [
      env.DB.prepare(
        "INSERT INTO _checks SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM accounts WHERE participant_id=?) AND NOT EXISTS(SELECT 1 FROM groups WHERE creator_id=?) AND NOT EXISTS(SELECT 1 FROM reservations WHERE participant_id=?) AND NOT EXISTS(SELECT 1 FROM completions WHERE participant_id=?) THEN 1 ELSE 0 END",
      ).bind(old.id, actor.id, actor.id, actor.id),
      env.DB.prepare("UPDATE participant_characters SET participant_id=? WHERE participant_id=?").bind(
        old.id,
        actor.id,
      ),
      env.DB.prepare("UPDATE accounts SET participant_id=? WHERE id=?").bind(old.id, actor.account_id),
      env.DB.prepare("UPDATE participants SET token_hash=? WHERE id=?").bind(await sha(random()), old.id),
      env.DB.prepare("DELETE FROM participants WHERE id=?").bind(actor.id),
      env.DB.prepare("DELETE FROM _checks"),
    ];
    try {
      await env.DB.batch(guards);
    } catch (_) {
      error(409, "Collegamento in conflitto con dati esistenti. Nessuna prenotazione è stata sovrascritta.");
    }
    return reply({ ok: true });
  }
  if (path === "/account/admin/roles") {
    if (typeof body.account_id !== "string" || !["organizer", "member"].includes(body.role))
      error(400, "Ruolo non valido.");
    if (body.role === "organizer")
      await env.DB.prepare(
        "INSERT INTO account_roles SELECT id,'organizer' FROM accounts WHERE id=? AND disabled_at IS NULL ON CONFLICT(account_id) DO NOTHING",
      )
        .bind(body.account_id)
        .run();
    else {
      try {
        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO _checks SELECT CASE WHEN (SELECT COUNT(*) FROM account_roles)>1 OR NOT EXISTS(SELECT 1 FROM account_roles WHERE account_id=?) THEN 1 ELSE 0 END",
          ).bind(body.account_id),
          env.DB.prepare("DELETE FROM account_roles WHERE account_id=?").bind(body.account_id),
          env.DB.prepare("DELETE FROM _checks"),
        ]);
      } catch (_) {
        error(409, "Deve rimanere almeno un organizzatore.");
      }
    }
    return reply({ ok: true });
  }
  if (path === "/account/admin/revoke-sessions") {
    if (typeof body.account_id !== "string") error(400, "Account non valido.");
    await env.DB.prepare("DELETE FROM account_sessions WHERE account_id=?").bind(body.account_id).run();
    return reply({ ok: true });
  }
  error(404, "Operazione account non trovata.");
}
export default {
  route,
  session,
  authorize,
  csrf,
  owned,
  assertOwned,
  refreshOwnership,
  cleanup,
  me,
  discover,
  sealed,
  currentRoster,
};
