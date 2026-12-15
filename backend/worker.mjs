import { backendConfig, rosterURL, allowedOrigins } from "./config.mjs";
import Collection from "./collection.mjs";
import { agendaSlots, agendaDays, bookingCutoff } from "./calendar.mjs";
import { organizerPage } from "./organizer.mjs";
import Accounts from "./account.mjs";
import Auction from "./auction.mjs";
import Telegram from "./telegram.mjs";
const DAY = 86400000;
const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const text = (v, max = 100) => typeof v === "string" && v.length > 0 && v.length <= max;
const hash = async (value) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
const canonical = (value) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
const token = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
export async function cleanup(env, now = new Date()) {
  env = backendConfig(env);
  const cutoff = new Date(now - DAY * 30).toISOString();
  await env.DB.batch(
    [
      "DELETE FROM groups WHERE starts_at < ?",
      "DELETE FROM completions WHERE confirmed_at < ?",
      "DELETE FROM commands WHERE created_at < ?",
      "DELETE FROM audit WHERE created_at < ?",
    ].map((sql) => env.DB.prepare(sql).bind(cutoff)),
  );
  await Accounts.cleanup(backendConfig(env, "account"), now);
  await Collection.cleanup(backendConfig(env, "collection"), now);
  await Auction.cleanup(backendConfig(env, "auction"), now);
  await Telegram.cleanup(backendConfig(env, "telegram"), now);
}
// Isolated acceptance can serve a real collector snapshot from its own assets.
// This flag is ignored outside the explicit test environment.
async function gameResponse(env, name, url, ttl = 60, headers = {}) {
  const collected = await Collection.snapshotResponse(backendConfig(env, "collection"), name, new Headers(headers));
  if (collected) return collected;
  if (/^(site|dashboard)\.json$/.test(name)) {
    const version = await Collection.publishedVersion(backendConfig(env, "collection"));
    if (version) {
      const source = new URL(url);
      source.searchParams.set("collection", version);
      url = source.href;
    }
  }
  if (env.GUILDBASE_ENV === "test" && env.ISOLATED_GAME_DATA === "true") {
    if (!env.ASSETS) return new Response("Isolated game data unavailable", { status: 503 });
    // Explicit read-only live guild snapshot source for phone acceptance. Static
    // catalog/players and every booking/account binding remain isolated.
    if (env.ROSTER_URL && (/^(site|dashboard)\.json$/.test(name) || /^craftables\.[a-f0-9]{12}\.json$/.test(name))) {
      try {
        const source = new URL(name, env.ROSTER_URL);
        const response = await (env.TEST_GAME_FETCH || fetch)(source.href, { headers, cf: { cacheTtl: ttl } });
        if (response.ok || response.status === 304) return response;
      } catch (_) {
        /* Bundled last-valid observation retains its source timestamp. */
      }
    }
    return env.ASSETS.fetch(new Request("https://isolated-data.invalid/data/" + name, { headers }));
  }
  const response = await (env.TEST_GAME_FETCH || fetch)(url, { headers, cf: { cacheTtl: ttl } });
  // The pre-release Pages build has no lazy projection yet. Use this release's
  // production-derived bundle only for missing projection/feature files until
  // its first collection publishes them. Source timestamps are unchanged.
  if (
    response.status === 404 &&
    env.ASSETS &&
    (name === "dashboard.json" || /^craftables\.[a-f0-9]{12}\.json$/.test(name))
  )
    return env.ASSETS.fetch(new Request("https://snapshot-assets.invalid/data/" + name, { headers }));
  return response;
}
async function roster(env) {
  if (env.TEST_ROSTER) return env.TEST_ROSTER;
  const response = await gameResponse(env, "site.json", rosterURL(env));
  if (!response.ok) fail(503, "Roster temporaneamente non disponibile.");
  const data = await response.json();
  if (!Array.isArray(data.members) || !data.last_success_at || Date.now() - Date.parse(data.last_success_at) > 30 * DAY)
    fail(503, "Il roster deve essere aggiornato prima di modificare i gruppi.");
  return data;
}
async function validateDungeon(env, id, booking = true) {
  let data = env.TEST_CATALOG;
  if (!data) {
    const response = await gameResponse(env, "dungeons.json", env.CATALOG_URL, 300);
    if (!response.ok) fail(503, "Catalogo temporaneamente non disponibile.");
    data = await response.json();
  }
  if (!text(id) || !data.dungeons.some((d) => d.id === id && (!booking || d.party_size === 5)))
    fail(
      400,
      "Scegli un dungeon valido dal catalogo; per i gruppi occorre una dimensione verificata di cinque giocatori.",
    );
}
async function validateCharacter(env, id) {
  if (!text(id) || !(await roster(env)).members.some((m) => String(m.id) === id))
    fail(400, "Personaggio non presente nel roster attuale.");
}
async function snapshot(env, now) {
  const groups = (
    await env.DB.prepare(
      "SELECT g.slot,g.starts_at,g.dungeon_id,g.creator_id,g.revision,g.cancelled,g.updated_at,p.id AS proposal_id,d.departure_day,d.suggested_time,d.enrollment_closed,d.expires_at FROM groups g LEFT JOIN day_proposals d ON d.slot=g.slot LEFT JOIN proposal_instances p ON p.slot=g.slot AND p.is_current=1 ORDER BY g.starts_at",
    ).all()
  ).results;
  const reservations = (
    await env.DB.prepare(
      "SELECT r.slot,r.participant_id,p.nickname,r.character_id,s.role,r.seat,r.confirmed_revision FROM reservations r JOIN participants p ON p.id=r.participant_id JOIN seats s ON s.seat=r.seat ORDER BY r.slot,r.seat",
    ).all()
  ).results;
  const completions = (
    await env.DB.prepare(
      "SELECT c.character_id,c.dungeon_id,c.confirmed_at,c.participant_id,p.nickname FROM completions c JOIN participants p ON p.id=c.participant_id",
    ).all()
  ).results;
  const overrides = (await env.DB.prepare("SELECT character_id,dungeon_id,updated_at FROM completion_overrides").all())
    .results;
  // Only public roster IDs to suppress in presentation; no account IDs or associations leave D1.
  const hidden = (
    await env.DB.prepare(
      "SELECT c.character_id FROM participant_characters c JOIN accounts a ON a.participant_id=c.participant_id JOIN account_preferences p ON p.account_id=a.id WHERE a.disabled_at IS NULL AND p.main_id IS NOT NULL AND p.main_id<>c.character_id AND EXISTS (SELECT 1 FROM participant_characters selected WHERE selected.participant_id=a.participant_id AND selected.character_id=p.main_id)",
    ).all()
  ).results.map((r) => r.character_id);
  return {
    hidden_character_ids: hidden,
    server_time: now.toISOString(),
    timezone: "Europe/Rome",
    retention_days: 30,
    slots: agendaSlots(now),
    days: agendaDays(now),
    groups: groups.map((g) => ({ ...g, participants: reservations.filter((r) => r.slot === g.slot) })),
    manual_completions: completions,
    completion_overrides: overrides,
  };
}
async function authorize(request, env, admin = false, now = new Date()) {
  const account = await Accounts.session(request, backendConfig(env, "account"), now);
  if (account) {
    if (request.headers.get("Origin") && request.headers.get("Origin") !== new URL(request.url).origin)
      fail(403, "Apri il tuo account sul dominio personale GuildBase.");
    if (admin && !account.organizer) fail(403, "Ruolo organizzatore richiesto.");
    if (request.method !== "GET") Accounts.csrf(request, account);
    return account;
  }
  if (env.LEGACY_AUTH_ENABLED !== "true") fail(401, "Accedi con Battle.net per continuare.");
  const credential = request.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (!credential || credential.length > 512) fail(401, "Credenziale di invito richiesta.");
  if (admin) {
    if (
      !env.ORGANIZER_KEY ||
      env.ORGANIZER_KEY.length < 32 ||
      (await hash(credential)) !== (await hash(env.ORGANIZER_KEY))
    )
      fail(401, "Credenziale organizzatore non valida.");
    return { id: "_organizer" };
  }
  const participant = await env.DB.prepare(
    "SELECT id,nickname FROM participants WHERE token_hash=? AND NOT EXISTS(SELECT 1 FROM accounts WHERE participant_id=participants.id)",
  )
    .bind(await hash(credential))
    .first();
  if (!participant) fail(401, "Invito non valido o revocato. Chiedi un nuovo codice all’organizzatore.");
  return participant;
}
async function applyCommand(env, actor, body, path, now, makeStatements) {
  if (!text(body.request_id, 100) || !/^[-a-zA-Z0-9_]{8,100}$/.test(body.request_id))
    fail(400, "Identificatore della richiesta mancante.");
  const digest = await hash(canonical([path, body]));
  const old = await env.DB.prepare("SELECT body_hash FROM commands WHERE participant_id=? AND request_id=?")
    .bind(actor.id, body.request_id)
    .first();
  if (old) {
    if (old.body_hash !== digest) fail(409, "Identificatore già usato per una richiesta diversa.");
    return;
  }
  const statements = [],
    once = "NOT EXISTS (SELECT 1 FROM commands WHERE participant_id=? AND request_id=?)";
  const add = (sql, values = []) => statements.push(env.DB.prepare(sql).bind(...values));
  const guard = (condition, values = []) =>
    add(`INSERT INTO _checks(ok) SELECT CASE WHEN (${condition}) THEN 1 ELSE 0 END WHERE ${once}`, [
      ...values,
      actor.id,
      body.request_id,
    ]);
  const mutate = (sql, values = []) => add(sql.replaceAll("$ONCE", once), [...values, actor.id, body.request_id]);
  add(
    "INSERT INTO _checks(ok) SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM commands WHERE participant_id=? AND request_id=? AND body_hash<>?) THEN 1 ELSE 0 END",
    [actor.id, body.request_id, digest],
  );
  await makeStatements({ add, guard, mutate });
  Telegram.enqueue({ mutate }, backendConfig(env, "telegram"), actor, body, path, now);
  add(`INSERT INTO commands(participant_id,request_id,body_hash,created_at) SELECT ?,?,?,? WHERE ${once}`, [
    actor.id,
    body.request_id,
    digest,
    now.toISOString(),
    actor.id,
    body.request_id,
  ]);
  add("DELETE FROM _checks");
  try {
    await env.DB.batch(statements);
  } catch (_) {
    fail(
      409,
      "Il gruppo è cambiato, il posto non è più libero o il personaggio non è associato al tuo account. Aggiorna e riprova.",
    );
  }
}
function reserveSeat({ guard, mutate }, actor, body, now) {
  if (!text(body.character_id) || !["tank", "healer", "dps"].includes(body.role) || !Number.isInteger(body.revision))
    fail(400, "Scegli personaggio, ruolo e revisione del gruppo.");
  guard(
    `EXISTS (
      SELECT 1
      FROM groups g
      LEFT JOIN day_proposals d ON d.slot=g.slot
      WHERE g.slot=?
        AND g.cancelled=0
        AND COALESCE(d.enrollment_closed,0)=0
        AND COALESCE(d.expires_at,'9999')>?
        AND (d.slot IS NOT NULL OR g.starts_at>?)
        AND g.revision=?
    )`,
    [body.slot, now.toISOString(), bookingCutoff(now), body.revision],
  );
  guard(
    `EXISTS (
      SELECT 1 FROM participant_characters
      WHERE participant_id=? AND character_id=?
    )`,
    [actor.id, body.character_id],
  );
  // Guards and seat selection stay in applyCommand's single atomic batch.
  // Excluding this participant lets an update reuse their own seat. A missing
  // or occupied seat fails the NOT NULL/unique constraints and rolls back.
  mutate(
    `INSERT INTO reservations(slot,participant_id,character_id,seat,confirmed_revision,updated_at)
    SELECT ?,?,?,(
      SELECT s.seat
      FROM seats s
      WHERE s.role=?
        AND NOT EXISTS (
          SELECT 1 FROM reservations r
          WHERE r.slot=? AND r.seat=s.seat AND r.participant_id<>?
        )
      ORDER BY s.seat
      LIMIT 1
    ),?,?
    WHERE $ONCE
    ON CONFLICT(slot,participant_id) DO UPDATE SET
      character_id=excluded.character_id,
      seat=excluded.seat,
      confirmed_revision=excluded.confirmed_revision,
      updated_at=excluded.updated_at`,
    [body.slot, actor.id, body.character_id, body.role, body.slot, actor.id, body.revision, now.toISOString()],
  );
}
export async function handle(request, env, now = new Date(), ctx = null) {
  try {
    env = backendConfig(env);
  } catch (error) {
    return json({ error: error.message }, 503);
  }
  const origin = request.headers.get("Origin"),
    allowed = allowedOrigins(env);
  const sameOrigin = origin === new URL(request.url).origin;
  const cors =
    origin && (allowed.includes(origin) || sameOrigin)
      ? {
          "Access-Control-Allow-Origin": origin,
          Vary: "Origin",
          "Access-Control-Allow-Headers": "Authorization, Content-Type, X-GuildBase-CSRF",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        }
      : {};
  try {
    if (origin && !allowed.includes(origin) && !sameOrigin) fail(403, "Origine non autorizzata.");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const appPath = new URL(request.url).pathname;
    if (appPath === "/app") return Response.redirect(new URL("/app/", request.url), 303);
    if (appPath.startsWith("/app/") && request.method === "GET") {
      const path = appPath.slice(4) || "/";
      // The account app must use its serving Worker, including isolated test
      // deployments. Never inherit the production URL from shared static assets.
      if (path === "/service.json") {
        const config = { api_url: new URL(request.url).origin, auth_mode: "battlenet" },
          etag = '"' + (await hash(JSON.stringify(config))) + '"';
        const headers = { "Cache-Control": "public, no-cache", ETag: etag };
        return request.headers.get("If-None-Match") === etag
          ? new Response(null, { status: 304, headers })
          : json(config, 200, headers);
      }
      const conditional = new Headers();
      for (const name of ["If-None-Match", "If-Modified-Since"])
        if (request.headers.has(name)) conditional.set(name, request.headers.get(name));
      if (
        ["/data/site.json", "/data/dashboard.json", "/data/players.json", "/data/dungeons.json"].includes(path) ||
        /^\/data\/craftables\.[a-f0-9]{12}\.json$/.test(path)
      ) {
        const source = new URL("https://mbarisione.github.io/GuildBase" + path);
        const response = await gameResponse(env, path.split("/").pop(), source.href, 60, conditional);
        if (!response.ok && response.status !== 304)
          return new Response("Published game data unavailable", {
            status: 503,
            headers: { "Cache-Control": "no-store" },
          });
        const headers = new Headers({
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": /^\/data\/craftables\.[a-f0-9]{12}\.json$/.test(path)
            ? "public, max-age=31536000, immutable"
            : "public, no-cache",
          "X-Content-Type-Options": "nosniff",
        });
        for (const name of ["ETag", "Last-Modified"])
          if (response.headers.has(name)) headers.set(name, response.headers.get(name));
        return new Response(response.body, { status: response.status, headers });
      }
      const referenceAsset =
        /^\/data\/reference\/(?:profession-\d+|dungeon-[a-z0-9-]+)\.[a-f0-9]{12}\.json$/.test(path) ||
        /^\/data\/reference\/license-(?:libprofessiondb|allthethings|everythingquests|norgannondb|eglink|wowsimsforever|classicitems)\.[a-f0-9]{12}\.txt$/.test(
          path,
        );
      if (
        !referenceAsset &&
        ![
          "/",
          "/index.html",
          "/app.js",
          "/growth.js",
          "/guides.js",
          "/data/catalog.json",
          "/styles.css",
          "/favicon.svg",
          "/service.json",
          "/logo-light.svg",
          "/logo-dark.svg",
          "/icon-180.png",
          "/icon-192.png",
          "/icon-512.png",
          "/manifest.webmanifest",
        ].includes(path) &&
        !/^\/assets\/game\/(?:class-\d+|profession-\d+|race-\d+-(?:male|female)|item-(?:2838|2850|3486|11287|4470|2841|10938|2880|3466))\.jpg$/.test(
          path,
        )
      )
        return new Response("Not found", { status: 404 });
      if (!env.ASSETS) return new Response("Account app not configured", { status: 503 });
      const url = new URL(request.url);
      url.pathname = path === "/" ? "/index.html" : path;
      const asset = await env.ASSETS.fetch(new Request(url, { method: "GET", headers: conditional }));
      const headers = new Headers(asset.headers);
      headers.set("Referrer-Policy", "no-referrer");
      headers.set("X-Frame-Options", "DENY");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set(
        "Cache-Control",
        path === "/" || path === "/index.html"
          ? "no-store"
          : referenceAsset || /^[a-f0-9]{12}$/.test(new URL(request.url).searchParams.get("v") || "")
            ? "public, max-age=31536000, immutable"
            : "public, no-cache",
      );
      return new Response(asset.body, { status: asset.status, headers });
    }
    if (!env.DB) fail(503, "Servizio condiviso non configurato.");
    const collectionRoute = await Collection.route(request, backendConfig(env, "collection"), ctx);
    if (collectionRoute) return collectionRoute;
    await cleanup(env, now);
    const accountRoute = await Accounts.route(request, backendConfig(env, "account"), now);
    if (accountRoute) return accountRoute;
    const auctionRoute = await Auction.route(request, backendConfig(env, "auction"), now, ctx);
    if (auctionRoute) return auctionRoute;
    const path = new URL(request.url).pathname.replace(/\/$/, "") || "/";
    if (request.method === "GET" && path === "/organizer") {
      if (env.LEGACY_AUTH_ENABLED !== "true") return Response.redirect(new URL("/app/#account", request.url), 303);
      return new Response(organizerPage(), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Frame-Options": "DENY",
          "Referrer-Policy": "no-referrer",
        },
      });
    }
    if (request.method === "GET" && path === "/agenda") return json(await snapshot(env, now), 200, cors);
    if (request.method === "POST" && path === "/maintenance") {
      // This endpoint can only perform the same expired-record cleanup as a public GET.
      return json({ ok: true }, 200, cors);
    }
    const actor = await authorize(request, env, path.startsWith("/admin/"), now);
    const proposalMatch = path.match(/^\/proposals\/([a-f0-9-]{32,36})$/);
    if (request.method === "GET" && proposalMatch) {
      if (actor.account_id) {
        await Accounts.refreshOwnership(backendConfig(env, "account"), actor, now);
        if (!(await Accounts.owned(backendConfig(env, "account"), actor, now)).length)
          fail(403, "È richiesto un personaggio verificato del roster.");
      }
      const proposal = await Telegram.readProposal(backendConfig(env, "telegram"), proposalMatch[1]);
      if (!proposal) fail(404, "Proposta scaduta o non disponibile.");
      return json({ status: Telegram.status(proposal, now), proposal }, 200, cors);
    }
    if (request.method === "GET" && path === "/admin/participants")
      return json(
        {
          participants: (
            await env.DB.prepare("SELECT id,nickname,created_at FROM participants ORDER BY nickname").all()
          ).results,
          associations: (await env.DB.prepare("SELECT participant_id,character_id FROM participant_characters").all())
            .results,
        },
        200,
        cors,
      );
    if (request.method === "GET" && path === "/admin/roster")
      return json({ members: (await roster(env)).members.map((m) => ({ id: String(m.id), name: m.name })) }, 200, cors);
    if (request.method === "GET" && path === "/me")
      return json(
        actor.account_id
          ? await Accounts.me(backendConfig(env, "account"), actor, now)
          : {
              ...actor,
              character_ids: (
                await env.DB.prepare("SELECT character_id FROM participant_characters WHERE participant_id=?")
                  .bind(actor.id)
                  .all()
              ).results.map((r) => r.character_id),
            },
        200,
        cors,
      );
    if (request.method !== "POST") fail(405, "Metodo non supportato.");
    const raw = await request.text();
    if (raw.length > 8192) fail(413, "Richiesta troppo grande.");
    let body;
    try {
      body = JSON.parse(raw);
    } catch (_) {
      fail(400, "Richiesta non valida.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Richiesta non valida.");
    if (
      actor.account_id &&
      ["/admin/participants", "/admin/rotate", "/admin/characters", "/admin/revoke"].includes(path)
    )
      fail(403, "I profili vengono collegati con identità e proprietà verificate Battle.net.");
    if (actor.account_id && ["/propose", "/change-dungeon", "/edit-proposal"].includes(path)) {
      await Accounts.refreshOwnership(backendConfig(env, "account"), actor, now);
      if (!actor.organizer && !(await Accounts.owned(backendConfig(env, "account"), actor, now)).length)
        fail(403, "È richiesto almeno un personaggio verificato del roster.");
    }
    if (actor.account_id && body.character_id)
      await Accounts.assertOwned(backendConfig(env, "account"), actor, body.character_id, now);
    if (path === "/admin/participants") {
      if (!text(body.nickname, 40) || !Array.isArray(body.character_ids) || body.character_ids.length > 30)
        fail(400, "Nickname o personaggi non validi.");
      const ids = [...new Set(body.character_ids)];
      for (const id of ids) await validateCharacter(env, id);
      const id = crypto.randomUUID(),
        credential = token();
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO participants VALUES (?,?,?,?)").bind(
            id,
            body.nickname.trim(),
            await hash(credential),
            now.toISOString(),
          ),
          ...ids.map((char) => env.DB.prepare("INSERT INTO participant_characters VALUES (?,?)").bind(id, char)),
        ]);
      } catch (_) {
        fail(409, "Nickname o personaggio già associato.");
      }
      return json({ id, nickname: body.nickname.trim(), credential }, 201, cors);
    }
    if (path === "/admin/rotate") {
      if (!text(body.participant_id)) fail(400, "Partecipante non valido.");
      const credential = token();
      const result = await env.DB.prepare("UPDATE participants SET token_hash=? WHERE id=?")
        .bind(await hash(credential), body.participant_id)
        .run();
      if (!result.meta.changes) fail(404, "Partecipante non trovato.");
      return json({ id: body.participant_id, credential }, 200, cors);
    }
    if (path === "/admin/characters") {
      if (!text(body.participant_id) || !Array.isArray(body.character_ids) || body.character_ids.length > 30)
        fail(400, "Associazioni non valide.");
      const ids = [...new Set(body.character_ids)];
      for (const id of ids) await validateCharacter(env, id);
      const existing = (
        await env.DB.prepare("SELECT character_id FROM participant_characters WHERE participant_id=?")
          .bind(body.participant_id)
          .all()
      ).results.map((r) => r.character_id);
      try {
        await env.DB.batch([
          ...existing
            .filter((id) => !ids.includes(id))
            .map((id) =>
              env.DB.prepare("DELETE FROM participant_characters WHERE participant_id=? AND character_id=?").bind(
                body.participant_id,
                id,
              ),
            ),
          ...ids
            .filter((id) => !existing.includes(id))
            .map((id) =>
              env.DB.prepare("INSERT INTO participant_characters VALUES (?,?)").bind(body.participant_id, id),
            ),
        ]);
      } catch (_) {
        fail(409, "Personaggio già associato a un altro partecipante.");
      }
      return json({ ok: true }, 200, cors);
    }
    if (path === "/admin/revoke") {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM groups WHERE creator_id=?").bind(body.participant_id),
        env.DB.prepare("DELETE FROM participants WHERE id=?").bind(body.participant_id),
      ]);
      return json({ ok: true }, 200, cors);
    }
    if (
      ![
        "/propose",
        "/reserve",
        "/leave",
        "/cancel",
        "/change-dungeon",
        "/edit-proposal",
        "/enrollment",
        "/suggested-time",
        "/completion",
        "/admin/correct",
      ].includes(path)
    )
      fail(404, "Operazione non trovata.");
    if (["/propose", "/change-dungeon", "/edit-proposal", "/completion"].includes(path))
      await validateDungeon(env, body.dungeon_id, path !== "/completion");
    if (path === "/edit-proposal" && (!Number.isInteger(body.revision) || body.revision < 1))
      fail(400, "Revisione della proposta non valida.");
    if (
      path === "/edit-proposal" &&
      body.expected_time != null &&
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.expected_time)
    )
      fail(400, "Orario salvato non valido: riapri l'editor.");
    if (path === "/reserve" && (Object.hasOwn(body, "dungeon_id") || Object.hasOwn(body, "suggested_time")))
      fail(400, "Per cambiare dungeon o orario usa Modifica proposta. La prenotazione non modifica la proposta.");
    if (
      path === "/edit-proposal" &&
      body.suggested_time != null &&
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.suggested_time)
    )
      fail(400, "Orario indicativo non valido.");
    if (body.character_id) await validateCharacter(env, body.character_id);
    // Resolve stable links before authorization guards; never accept an arbitrary alias.
    if (body.proposal_id && path !== "/propose") {
      const p = await Telegram.readProposal(backendConfig(env, "telegram"), body.proposal_id);
      if (!p || !p.is_current) fail(409, "Proposta non disponibile.");
      body.slot = p.slot;
    }
    if (path === "/propose" && body.date) {
      if (!agendaDays(now).some((d) => d.date === body.date)) fail(400, "Scegli una delle sette date disponibili.");
      if (body.suggested_time != null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.suggested_time))
        fail(400, "Orario indicativo non valido.");
      // Deterministic identity for retried commands, without disclosing account IDs.
      const digest = await hash(actor.id + ":" + body.request_id);
      body.slot = [
        digest.slice(0, 8),
        digest.slice(8, 12),
        digest.slice(12, 16),
        digest.slice(16, 20),
        digest.slice(20, 32),
      ].join("-");
    }
    if (path !== "/completion" && !text(body.slot)) fail(400, "Orario non valido.");
    await applyCommand(env, actor, body, path, now, async (statements) => {
      const { guard, mutate } = statements;
      if (path === "/propose") {
        const day = body.date ? agendaDays(now).find((d) => d.date === body.date) : null;
        const slot = day || agendaSlots(now).find((s) => s.slot === body.slot);
        if (!slot || (!day && slot.starts_at <= now.toISOString()))
          fail(400, "Scegli una partenza futura tra i 14 orari disponibili.");
        guard("NOT EXISTS (SELECT 1 FROM groups WHERE slot=? AND cancelled=0)", [body.slot]);
        const departureDay = day?.date || body.slot.slice(0, 10);
        guard(
          `(SELECT COUNT(*) FROM groups g LEFT JOIN day_proposals d ON d.slot=g.slot WHERE g.cancelled=0 AND COALESCE(d.departure_day,substr(g.slot,1,10))=? AND ((d.slot IS NOT NULL AND d.expires_at>?) OR (d.slot IS NULL AND g.starts_at>?)))<3`,
          [departureDay, now.toISOString(), bookingCutoff(now)],
        );
        mutate(
          `INSERT INTO groups(slot,starts_at,dungeon_id,creator_id,revision,cancelled,updated_at) SELECT ?,?,?,?,1,0,? WHERE $ONCE ON CONFLICT(slot) DO UPDATE SET dungeon_id=excluded.dungeon_id,creator_id=excluded.creator_id,revision=groups.revision+1,cancelled=0,updated_at=excluded.updated_at`,
          [body.slot, slot.starts_at, body.dungeon_id, actor.id, now.toISOString()],
        );
        if (day)
          mutate("INSERT INTO day_proposals(slot,departure_day,suggested_time,expires_at) SELECT ?,?,?,? WHERE $ONCE", [
            body.slot,
            day.date,
            body.suggested_time || null,
            day.expires_at,
          ]);
        if (body.character_id) {
          guard("EXISTS (SELECT 1 FROM participant_characters WHERE participant_id=? AND character_id=?)", [
            actor.id,
            body.character_id,
          ]);
          if (!["tank", "healer", "dps"].includes(body.role)) fail(400, "Ruolo non valido.");
          mutate(
            `INSERT INTO reservations(slot,participant_id,character_id,seat,confirmed_revision,updated_at) SELECT ?,?,?,(SELECT MIN(seat) FROM seats WHERE role=?),(SELECT revision FROM groups WHERE slot=?),? WHERE $ONCE`,
            [body.slot, actor.id, body.character_id, body.role, body.slot, now.toISOString()],
          );
        }
      } else if (path === "/reserve") reserveSeat(statements, actor, body, now);
      else if (path === "/completion") {
        if (body.completed !== null && typeof body.completed !== "boolean") fail(400, "Conferma non valida.");
        guard("EXISTS (SELECT 1 FROM participant_characters WHERE participant_id=? AND character_id=?)", [
          actor.id,
          body.character_id,
        ]);
        if (body.completed === true)
          mutate(
            `INSERT INTO completions SELECT ?,?,?,? WHERE $ONCE ON CONFLICT(character_id,dungeon_id) DO UPDATE SET confirmed_at=excluded.confirmed_at,participant_id=excluded.participant_id`,
            [actor.id, body.character_id, body.dungeon_id, now.toISOString()],
          );
        else
          mutate("DELETE FROM completions WHERE participant_id=? AND character_id=? AND dungeon_id=? AND $ONCE", [
            actor.id,
            body.character_id,
            body.dungeon_id,
          ]);
        if (body.completed === false)
          mutate(
            `INSERT INTO completion_overrides SELECT ?,?,?,? WHERE $ONCE ON CONFLICT(character_id,dungeon_id) DO UPDATE SET participant_id=excluded.participant_id,updated_at=excluded.updated_at`,
            [actor.id, body.character_id, body.dungeon_id, now.toISOString()],
          );
        else
          mutate(
            "DELETE FROM completion_overrides WHERE participant_id=? AND character_id=? AND dungeon_id=? AND $ONCE",
            [actor.id, body.character_id, body.dungeon_id],
          );
      } else {
        guard(
          "EXISTS (SELECT 1 FROM groups g LEFT JOIN day_proposals d ON d.slot=g.slot WHERE g.slot=? AND g.cancelled=0 AND ((d.slot IS NOT NULL AND d.expires_at>?) OR (d.slot IS NULL AND g.starts_at>?)))",
          [body.slot, now.toISOString(), bookingCutoff(now)],
        );
        if (path === "/edit-proposal") {
          guard("EXISTS(SELECT 1 FROM groups WHERE slot=? AND creator_id=? AND revision=?)", [
            body.slot,
            actor.id,
            body.revision,
          ]);
          const day = await env.DB.prepare("SELECT suggested_time FROM day_proposals WHERE slot=?")
            .bind(body.slot)
            .first();
          if (day) {
            if (!Object.hasOwn(body, "expected_time")) fail(400, "Riapri l'editor dalla proposta salvata.");
            guard("EXISTS(SELECT 1 FROM day_proposals WHERE slot=? AND suggested_time IS ?)", [
              body.slot,
              body.expected_time,
            ]);
            mutate("UPDATE day_proposals SET suggested_time=? WHERE slot=? AND $ONCE", [
              body.suggested_time || null,
              body.slot,
            ]);
          } else if (body.suggested_time != null) fail(400, "L'orario della proposta storica resta invariato.");
          mutate(
            "UPDATE groups SET revision=revision+CASE WHEN dungeon_id<>? THEN 1 ELSE 0 END,dungeon_id=?,updated_at=? WHERE slot=? AND $ONCE",
            [body.dungeon_id, body.dungeon_id, now.toISOString(), body.slot],
          );
        }
        if (["/enrollment", "/suggested-time"].includes(path)) {
          guard(
            "EXISTS(SELECT 1 FROM groups g JOIN day_proposals d ON d.slot=g.slot WHERE g.slot=? AND g.creator_id=? AND g.revision=?)",
            [body.slot, actor.id, body.revision],
          );
          if (path === "/enrollment") {
            if (typeof body.closed !== "boolean") fail(400, "Stato iscrizioni non valido.");
            mutate("UPDATE day_proposals SET enrollment_closed=? WHERE slot=? AND $ONCE", [
              body.closed ? 1 : 0,
              body.slot,
            ]);
          } else {
            if (body.suggested_time != null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.suggested_time))
              fail(400, "Orario indicativo non valido.");
            mutate("UPDATE day_proposals SET suggested_time=? WHERE slot=? AND $ONCE", [
              body.suggested_time || null,
              body.slot,
            ]);
          }
        }
        if (path === "/leave") {
          Telegram.enqueueWithdrawal({ mutate }, backendConfig(env, "telegram"), actor, body, now);
          mutate("DELETE FROM reservations WHERE slot=? AND participant_id=? AND $ONCE", [body.slot, actor.id]);
        }
        if (path === "/admin/correct")
          mutate("DELETE FROM reservations WHERE slot=? AND participant_id=? AND $ONCE", [
            body.slot,
            body.participant_id,
          ]);
        if (path === "/cancel" || path === "/change-dungeon") {
          guard("EXISTS (SELECT 1 FROM groups WHERE slot=? AND creator_id=? AND revision=?)", [
            body.slot,
            actor.id,
            body.revision,
          ]);
          if (path === "/cancel") {
            mutate("DELETE FROM reservations WHERE slot=? AND $ONCE", [body.slot]);
            mutate("UPDATE groups SET cancelled=1,revision=revision+1,updated_at=? WHERE slot=? AND $ONCE", [
              now.toISOString(),
              body.slot,
            ]);
          } else
            mutate(
              "UPDATE groups SET dungeon_id=?,revision=revision+1,updated_at=? WHERE slot=? AND dungeon_id<>? AND $ONCE",
              [body.dungeon_id, now.toISOString(), body.slot, body.dungeon_id],
            );
        }
      }
      mutate("INSERT INTO audit SELECT ?,?,?,?,? WHERE $ONCE", [
        crypto.randomUUID(),
        actor.id,
        path,
        body.slot || body.character_id,
        now.toISOString(),
      ]);
    });
    return json(await snapshot(env, now), 200, cors);
  } catch (error) {
    return json(
      { error: error.status ? error.message : "Servizio condiviso temporaneamente non disponibile." },
      error.status || 503,
      cors,
    );
  }
}
export default {
  async fetch(request, env, ctx) {
    const response = await handle(request, env, new Date(), ctx);
    if (ctx && response.ok && request.method === "POST" && Telegram.configured(backendConfig(env, "telegram")))
      ctx.waitUntil(Telegram.drain(backendConfig(env, "telegram")).catch(() => {}));
    return response;
  },
  scheduled(event, env, ctx) {
    env = backendConfig(env);
    ctx.waitUntil(
      (async () => {
        if (event.cron === "* * * * *") {
          await Telegram.drain(backendConfig(env, "telegram"));
        } else await cleanup(env);
      })().catch(() => {}),
    );
  },
};
