import { departureExpiry } from "./calendar.mjs";
// Durable, disabled-by-default Telegram outbox. Never log upstream URLs/errors.
const APP = "https://guildbase-api.personal-migration.workers.dev/app/";
function announcementApp(env) {
  const value = env.TEST_APP_URL || env.APP_URL || (env.GUILDBASE_ENV === "test" ? null : APP);
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.pathname !== "/app/" ||
      url.search ||
      url.hash ||
      url.username ||
      url.password ||
      (env.GUILDBASE_ENV === "test" && url.origin === new URL(APP).origin)
    )
      throw Error();
    return url.href;
  } catch (_) {
    throw problem("app_not_configured");
  }
}
const groupPaths = new Set([
  "/propose",
  "/reserve",
  "/leave",
  "/cancel",
  "/change-dungeon",
  "/edit-proposal",
  "/enrollment",
  "/suggested-time",
  "/admin/correct",
]);
function configured(env) {
  return (
    env.TELEGRAM_ENABLED === "true" &&
    /^\d+:[A-Za-z0-9_-]{20,}$/.test(env.TELEGRAM_BOT_TOKEN || "") &&
    /^-\d+$/.test(env.TELEGRAM_CHAT_ID || "") &&
    ["group", "supergroup", "channel"].includes(env.TELEGRAM_CHAT_TYPE)
  );
}
function enqueue({ mutate }, env, actor, body, path, now) {
  if (!groupPaths.has(path)) return;
  if (path === "/propose")
    mutate("UPDATE proposal_instances SET is_current=0 WHERE slot=? AND is_current=1 AND $ONCE", [body.slot]);
  mutate(
    `INSERT INTO proposal_instances SELECT CASE WHEN EXISTS(SELECT 1 FROM day_proposals d WHERE d.slot=g.slot) THEN g.slot ELSE ? END,g.slot,g.starts_at,g.dungeon_id,g.creator_id,g.revision,g.cancelled,1,?,? FROM groups g WHERE g.slot=? AND NOT EXISTS(SELECT 1 FROM proposal_instances p WHERE p.slot=g.slot AND p.is_current=1) AND $ONCE`,
    [crypto.randomUUID(), now.toISOString(), now.toISOString(), body.slot],
  );
  mutate(
    `UPDATE proposal_instances SET dungeon_id=(SELECT dungeon_id FROM groups WHERE slot=proposal_instances.slot),revision=(SELECT revision FROM groups WHERE slot=proposal_instances.slot),cancelled=(SELECT cancelled FROM groups WHERE slot=proposal_instances.slot),updated_at=? WHERE slot=? AND is_current=1 AND $ONCE`,
    [now.toISOString(), body.slot],
  );
  mutate(
    `INSERT INTO telegram_outbox(proposal_id,state,updated_at) SELECT id,?,? FROM proposal_instances WHERE slot=? AND is_current=1 AND $ONCE ON CONFLICT(proposal_id) DO UPDATE SET version=telegram_outbox.version+1,state=CASE WHEN telegram_outbox.state IN ('ambiguous','blocked','sending','suppressed') THEN telegram_outbox.state ELSE excluded.state END,updated_at=excluded.updated_at`,
    [configured(env) ? "pending" : "disabled", now.toISOString(), body.slot],
  );
}
// Called inside the booking transaction, before deleting the actual seat. A no-op
// or replay cannot create work; cancelling an event never calls this function.
function enqueueWithdrawal({ mutate }, env, actor, body, now) {
  mutate(
    `UPDATE telegram_vacancies SET obsolete=1 WHERE parent_id IN(SELECT id FROM proposal_instances WHERE slot=?) AND seat IN(SELECT seat FROM reservations WHERE slot=? AND participant_id=?) AND $ONCE`,
    [body.slot, body.slot, actor.id],
  );
  mutate(
    `INSERT INTO telegram_vacancies(proposal_id,parent_id,seat,state,updated_at)
    SELECT ?,p.id,r.seat,?,? FROM reservations r JOIN groups g ON g.slot=r.slot JOIN proposal_instances p ON p.slot=g.slot AND p.is_current=1
    WHERE r.slot=? AND r.participant_id=? AND g.cancelled=0 AND $ONCE`,
    [crypto.randomUUID(), configured(env) ? "pending" : "disabled", now.toISOString(), body.slot, actor.id],
  );
}
async function readProposal(env, id) {
  const row = await env.DB.prepare(
    `SELECT p.*,d.departure_day,d.suggested_time,d.enrollment_closed,d.expires_at,COALESCE((SELECT json_group_array(json_object('participant_id',r.participant_id,'nickname',n.nickname,'character_id',r.character_id,'role',s.role,'confirmed_revision',r.confirmed_revision)) FROM reservations r JOIN participants n ON n.id=r.participant_id JOIN seats s ON s.seat=r.seat WHERE r.slot=p.slot AND p.is_current=1),'[]') AS people FROM proposal_instances p LEFT JOIN day_proposals d ON d.slot=p.slot WHERE p.id=?`,
  )
    .bind(id)
    .first();
  if (!row) return null;
  const { people, ...p } = row;
  return { ...p, proposal_id: p.id, participants: JSON.parse(people) };
}
function status(p, now = new Date()) {
  return !p
    ? "expired"
    : p.cancelled || !p.is_current
      ? "cancelled"
      : Date.parse(p.expires_at || departureExpiry(p.starts_at)) <= now.getTime()
        ? "expired"
        : "active";
}
function message(p, roster, catalog, base = APP, now = new Date()) {
  const clean = (v) =>
      String(v || "")
        .replace(/[\x00-\x1f]/g, " ")
        .slice(0, 120),
    name = catalog.dungeons.find((d) => d.id === p.dungeon_id)?.name || p.dungeon_id;
  const date = new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(p.starts_at)),
    hour = new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(p.starts_at));
  const lines = [
      p.departure_day
        ? `${clean(name)} · ${date} · ${p.suggested_time ? "Orario indicativo " + p.suggested_time : "Orario da concordare"}`
        : `${clean(name)} · ${date}, ore ${hour}`,
    ],
    state = status(p, now),
    roles = { tank: "Tank", healer: "Healer", dps: "DPS" };
  if (state !== "active") lines.push(state === "cancelled" ? "Proposta annullata." : "Partenza passata.");
  else {
    if (p.enrollment_closed) lines.push("Iscrizioni chiuse dal proponente.");
    const people = [...p.participants].sort(
      (a, b) =>
        ["tank", "healer", "dps"].indexOf(a.role) - ["tank", "healer", "dps"].indexOf(b.role) ||
        a.character_id.localeCompare(b.character_id),
    );
    for (const person of people) {
      const character = roster.members.find((m) => String(m.id) === person.character_id)?.name || "Personaggio";
      lines.push(
        `${clean(character)} si è prenotato come ${roles[person.role]}.${person.confirmed_revision !== p.revision ? " Da riconfermare dopo il cambio di istanza." : ""}`,
      );
    }
    if (!people.length) lines.push("Nessun posto prenotato.");
    const free = ["tank", "healer", "dps"].map((role) => ({
      role,
      count: (role === "dps" ? 3 : 1) - people.filter((p) => p.role === role).length,
    }));
    const total = free.reduce((n, r) => n + r.count, 0);
    lines.push(
      total
        ? `${total} ${total === 1 ? "posto libero" : "posti liberi"} · ${free
            .filter((r) => r.count)
            .map((r) => r.count + " " + roles[r.role])
            .join(" · ")}`
        : "Gruppo al completo · 0 posti liberi",
    );
  }
  return {
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [{ text: state === "active" ? "Apri e prenotati" : "Apri proposta", url: base + "#calendar?proposal=" + p.id }],
      ],
    },
    link_preview_options: { is_disabled: true },
  };
}
const problem = (reason, status = null, retry = 0) => Object.assign(new Error(reason), { reason, status, retry });
function bindingConflict(error) {
  // Inspect only the constraint shape, never retain/print raw D1 error text.
  const text = String(error?.message || "") + " " + String(error?.cause?.message || "");
  return (
    /UNIQUE constraint failed/i.test(text) &&
    (text.includes("telegram message binding") ||
      ["telegram_outbox", "telegram_vacancies"].some((table) =>
        ["bot_id", "chat_id", "message_id"].every((column) => text.includes(table + "." + column)),
      ))
  );
}
async function call(env, method, body) {
  let response;
  try {
    response = await (env.TEST_TELEGRAM_FETCH || fetch)(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
      },
    );
  } catch (_) {
    throw problem("transport_ambiguous");
  }
  let data;
  try {
    data = await response.json();
  } catch (_) {
    throw problem("response_ambiguous", response.status);
  }
  if (response.ok && data.ok === true) return data.result;
  const code = Number(data.error_code) || response.status,
    description = String(data.description || "").toLowerCase();
  if (code === 429) {
    const retry = Number(data.parameters?.retry_after);
    throw problem("rate_limited", 429, Number.isSafeInteger(retry) && retry > 0 ? retry : 60);
  }
  if (code === 401 || code === 403) throw problem("permission_denied", code);
  if (code === 400 && description.includes("message is not modified")) throw problem("not_modified", 400);
  if (
    code === 400 &&
    (description.includes("message to edit not found") || description.includes("message can't be edited"))
  )
    throw problem("message_missing", 400);
  throw problem(code >= 500 ? "response_ambiguous" : "request_rejected", code);
}
async function gameData(env) {
  async function get(url, dataset) {
    const unavailable = (status) => Object.assign(problem("source_unavailable", status), { dataset });
    let response;
    try {
      response = await (env.TEST_GAME_FETCH || fetch)(url, { cf: { cacheTtl: 60 }, signal: AbortSignal.timeout(5000) });
    } catch (_) {
      throw unavailable();
    }
    if (!response.ok) throw unavailable(response.status);
    try {
      return await response.json();
    } catch (_) {
      throw unavailable(response.status);
    }
  }
  const [roster, catalog] = await Promise.all([
    env.TEST_ROSTER || get(env.ROSTER_URL || "https://mbarisione.github.io/GuildBase/data/site.json", "roster"),
    env.TEST_CATALOG || get(env.CATALOG_URL || "https://mbarisione.github.io/GuildBase/data/dungeons.json", "catalog"),
  ]);
  if (!Array.isArray(roster.members) || !Array.isArray(catalog.dungeons)) throw problem("source_unavailable");
  return { roster, catalog };
}
// Database time is evaluated by SQLite when each statement executes, not when
// JavaScript prepares it. Operator recovery uses the identical millisecond clock.
const DB_NOW = "(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const WORK = `(paused=2 OR EXISTS(SELECT 1 FROM telegram_outbox WHERE state='pending' AND next_at<=${DB_NOW}) OR EXISTS(SELECT 1 FROM telegram_outbox WHERE state='sending') OR EXISTS(SELECT 1 FROM telegram_vacancies v JOIN telegram_outbox o ON o.proposal_id=v.parent_id WHERE v.state='sending' OR (v.state='pending' AND v.next_at<=${DB_NOW} AND (v.obsolete=1 OR o.state IN ('synced','suppressed')))))`;
const LEASE = `EXISTS(SELECT 1 FROM telegram_control WHERE id=1 AND lease_token=? AND lease_until>${DB_NOW})`;
async function preflight(env, control, token) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(env.TELEGRAM_BOT_TOKEN + "|" + env.TELEGRAM_CHAT_ID + "|" + env.TELEGRAM_CHAT_TYPE),
  );
  const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
  if (control.paused !== 2 && control.config_hash === hash) return control.bot_id;
  const bot = await call(env, "getMe", {}),
    chat = await call(env, "getChat", { chat_id: env.TELEGRAM_CHAT_ID }),
    member = await call(env, "getChatMember", { chat_id: env.TELEGRAM_CHAT_ID, user_id: bot.id });
  const identity =
    Number.isSafeInteger(bot.id) &&
    bot.id > 0 &&
    bot.is_bot === true &&
    member.user?.id === bot.id &&
    member.user?.is_bot === true;
  // can_edit_messages covers other users' channel posts; our own announcements
  // need administrator status and can_post_messages, not that broader permission.
  const permitted =
    env.TELEGRAM_CHAT_TYPE === "channel"
      ? member.status === "administrator" && member.can_post_messages === true
      : ["member", "administrator", "creator", "restricted"].includes(member.status) &&
        !(member.status === "restricted" && (!member.is_member || !member.can_send_messages)) &&
        !(member.status === "member" && chat.permissions?.can_send_messages === false);
  if (
    !identity ||
    !Number.isSafeInteger(chat.id) ||
    chat.id >= 0 ||
    String(chat.id) !== env.TELEGRAM_CHAT_ID ||
    chat.type !== env.TELEGRAM_CHAT_TYPE ||
    !permitted
  )
    throw problem("chat_not_authorized");
  const saved = await env.DB.prepare(
    `UPDATE telegram_control SET config_hash=?,bot_id=?,paused=CASE WHEN paused=2 THEN 0 ELSE paused END WHERE id=1 AND ${LEASE}`,
  )
    .bind(hash, bot.id, token)
    .run();
  if (saved.meta.changes !== 1) throw problem("lease_lost");
  return bot.id;
}
async function drain(env, now = new Date()) {
  if (!configured(env)) return { state: "disabled" };
  // Idle ticks use one indexed read and no lease writes. Enqueue racing this read
  // is picked up by its own post-commit attempt or the unchanged one-minute cron.
  const ready = await env.DB.prepare(
    `SELECT ${WORK} AS has_work,(paused IN (0,2) AND next_at<=${DB_NOW} AND lease_until<=${DB_NOW}) AS ready FROM telegram_control WHERE id=1`,
  ).first();
  if (!ready?.has_work) return { state: "idle" };
  if (!ready.ready) return { state: "busy" };
  const token = crypto.randomUUID();
  const control = await env.DB.prepare(
    `UPDATE telegram_control SET lease_token=?,lease_until=${DB_NOW}+120000 WHERE id=1 AND lease_until<=${DB_NOW} AND next_at<=${DB_NOW} AND paused IN (0,2) AND ${WORK} RETURNING *`,
  )
    .bind(token)
    .first();
  if (!control) return { state: "busy" };
  let queue = "telegram_outbox",
    job = null,
    method = null,
    attempted = false,
    phase = "preflight";
  try {
    // Only the current live lease may classify an interrupted predecessor. A lost
    // first-send acknowledgement stays ambiguous even if the proposal has changed.
    for (const table of ["telegram_outbox", "telegram_vacancies"]) {
      await env.DB.prepare(
        `UPDATE ${table} SET state=CASE WHEN message_id IS NULL THEN 'ambiguous' ELSE 'pending' END,last_error='interrupted_delivery' WHERE state='sending' AND ${LEASE}`,
      )
        .bind(token)
        .run();
    }
    job = await env.DB.prepare(
      `SELECT * FROM telegram_outbox WHERE state='pending' AND next_at<=${DB_NOW} AND ${LEASE} ORDER BY updated_at,proposal_id LIMIT 1`,
    )
      .bind(token)
      .first();
    if (!job) {
      queue = "telegram_vacancies";
      job = await env.DB.prepare(
        `SELECT v.* FROM telegram_vacancies v JOIN telegram_outbox o ON o.proposal_id=v.parent_id WHERE v.state='pending' AND v.next_at<=${DB_NOW} AND (v.obsolete=1 OR o.state IN ('synced','suppressed')) AND ${LEASE} ORDER BY v.rowid LIMIT 1`,
      )
        .bind(token)
        .first();
    }
    const resumedBot = control.paused === 2 ? await preflight(env, control, token) : null;
    if (!job) return { state: control.paused === 2 ? "queue_resumed" : "idle" };
    const botId = resumedBot ?? (await preflight(env, control, token)),
      p = await readProposal(env, job.parent_id || job.proposal_id);
    if (!p) return { state: "gone" };
    if (job.chat_id && (job.chat_id !== env.TELEGRAM_CHAT_ID || job.bot_id !== botId))
      throw problem("destination_changed");
    const vacancy = queue === "telegram_vacancies";
    if (!job.message_id && (status(p, now) !== "active" || (vacancy && (job.obsolete || p.enrollment_closed)))) {
      const suppressed = await env.DB.prepare(
        `UPDATE ${queue} SET state='suppressed',delivered_version=version WHERE proposal_id=? AND version=? AND state='pending' AND message_id IS NULL AND ${LEASE}`,
      )
        .bind(job.proposal_id, job.version, token)
        .run();
      return { state: suppressed.meta.changes === 1 ? "suppressed" : "superseded" };
    }
    phase = "source";
    const app = announcementApp(env),
      { roster, catalog } = await gameData(env),
      body = { chat_id: env.TELEGRAM_CHAT_ID, ...message(p, roster, catalog, app, now) };
    if (vacancy) {
      const role = job.seat === 0 ? "Tank" : job.seat === 1 ? "Healer" : "DPS";
      const dungeon = catalog.dungeons.find((d) => d.id === p.dungeon_id)?.name || p.dungeon_id;
      body.text = `Si \u00e8 liberato un posto ${role} per ${String(dungeon)
        .replace(/[\x00-\x1f]/g, " ")
        .slice(0, 120)}.`;
      body.reply_markup = {
        inline_keyboard: [[{ text: "Apri il gruppo", url: app + "#calendar?proposal=" + encodeURIComponent(p.id) }]],
      };
    }
    method = job.message_id ? "editMessageText" : "sendMessage";
    if (job.message_id) body.message_id = job.message_id;
    else {
      body.disable_notification = false;
      body.allow_paid_broadcast = false;
    }
    // Claim exactly the version used to render. Checking and claiming are one SQL
    // operation, so a proposal update cannot slip between a read and the claim.
    phase = "claim";
    const fenced = await env.DB.prepare(
      `UPDATE ${queue} SET state='sending',chat_id=?,bot_id=?,attempts=attempts+1 WHERE proposal_id=? AND version=? AND state='pending' AND message_id IS ? AND delivered_version=? AND ${LEASE}${vacancy ? ` AND obsolete=0 AND EXISTS(SELECT 1 FROM proposal_instances p JOIN groups g ON g.slot=p.slot LEFT JOIN day_proposals d ON d.slot=g.slot JOIN telegram_outbox o ON o.proposal_id=p.id WHERE p.id=${queue}.parent_id AND p.is_current=1 AND g.cancelled=0 AND g.revision=${Number(p.revision)} AND COALESCE(d.enrollment_closed,0)=0 AND o.state='synced' AND o.version=o.delivered_version AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.slot=g.slot AND r.seat=${queue}.seat) AND ${DB_NOW}<ROUND((julianday(COALESCE(d.expires_at,datetime(g.starts_at,'+1 hour')))-2440587.5)*86400000))` : ""}`,
    )
      .bind(env.TELEGRAM_CHAT_ID, botId, job.proposal_id, job.version, job.message_id, job.delivered_version, token)
      .run();
    if (fenced.meta.changes !== 1) return { state: "superseded" };
    attempted = true;
    phase = "delivery";
    let result;
    try {
      result = await call(env, method, body);
    } catch (error) {
      if (error.reason !== "not_modified" || !job.message_id) throw error;
      result = { message_id: job.message_id, chat: { id: env.TELEGRAM_CHAT_ID } };
    }
    if (!Number.isSafeInteger(result?.message_id) || String(result?.chat?.id) !== env.TELEGRAM_CHAT_ID)
      throw problem("response_ambiguous");
    // Acknowledge only our in-flight attempt. A newer proposal version still needs
    // an edit, but must retain this first message ID to avoid a second send.
    let saved;
    try {
      saved = await env.DB.prepare(
        `UPDATE ${queue} SET message_id=?,delivered_version=?,state=CASE WHEN version=? THEN 'synced' ELSE 'pending' END,last_error=NULL,attempts=0,next_at=${DB_NOW}+3200 WHERE proposal_id=? AND version>=? AND state='sending' AND message_id IS ? AND delivered_version=? AND ${LEASE}`,
      )
        .bind(
          result.message_id,
          job.version,
          job.version,
          job.proposal_id,
          job.version,
          job.message_id,
          job.delivered_version,
          token,
        )
        .run();
    } catch (error) {
      if (bindingConflict(error)) throw problem("message_binding_conflict");
      throw error;
    }
    return { state: saved.meta.changes === 1 ? "delivered" : "lease_lost" };
  } catch (error) {
    if (error.reason === "lease_lost") return { state: "lease_lost" };
    const reason =
        error.reason ||
        (attempted ? "delivery_unconfirmed" : phase === "source" ? "source_unavailable" : "preparation_failed"),
      http = error.status || null;
    let previous;
    try {
      previous = JSON.parse(job?.last_error || "null");
    } catch (_) {}
    const failures =
      previous?.stage === phase && Number.isSafeInteger(previous.retry_count)
        ? Math.min(20, Math.max(0, previous.retry_count) + 1)
        : 1;
    const preparation = phase === "source" || phase === "preflight";
    let state = "pending",
      delay = Math.min(3600, 30 * 2 ** Math.min(7, (preparation ? failures : (job?.attempts || 0) + 1) - 1));
    if (
      [
        "permission_denied",
        "chat_not_authorized",
        "destination_changed",
        "message_missing",
        "request_rejected",
        "message_binding_conflict",
        "app_not_configured",
      ].includes(reason)
    )
      state = "blocked";
    // Preparation and explicit 429 rejections do not spend the delivery budget.
    // Unknown first sends never retry, including acknowledgement persistence loss.
    if (
      attempted &&
      method === "sendMessage" &&
      !["rate_limited", "permission_denied", "request_rejected"].includes(reason)
    )
      state = "ambiguous";
    if (reason === "rate_limited") delay = error.retry;
    if (!job) {
      if (control.paused !== 2 || phase !== "preflight") return { state: "lease_lost" };
      const paused = ["permission_denied", "chat_not_authorized"].includes(reason) ? 1 : 2;
      const saved = await env.DB.prepare(
        `UPDATE telegram_control SET paused=?,next_at=MAX(next_at,${DB_NOW}+?) WHERE id=1 AND paused=2 AND ${LEASE}`,
      )
        .bind(paused, (reason === "rate_limited" ? delay : paused === 1 ? 0 : 300) * 1000, token)
        .run();
      return { state: saved.meta.changes === 1 ? (paused === 1 ? "blocked" : "preflight_retry") : "lease_lost" };
    }
    if (reason === "rate_limited") {
      // A concurrent proposal update must not discard a chat-wide retry_after.
      const scheduled = await env.DB.prepare(
        `UPDATE telegram_control SET next_at=MAX(next_at,${DB_NOW}+?) WHERE id=1 AND ${LEASE}`,
      )
        .bind(delay * 1000, token)
        .run();
      if (scheduled.meta.changes !== 1) return { state: "lease_lost" };
    }
    if (attempted && reason !== "rate_limited" && job.attempts + 1 >= 8 && state === "pending") state = "blocked";
    const diagnostic = JSON.stringify({
      reason,
      http_status: http,
      observed_at: now.toISOString(),
      attempt_version: job.version,
      stage: phase,
      dataset: error.dataset || null,
      retry_count: failures,
    });
    // An old failure must not block/back off a newer proposal version. Unknown first
    // sends are the deliberate exception: ambiguity applies to the message identity.
    const saved = await env.DB.prepare(
      `UPDATE ${queue} SET state=CASE WHEN version=? OR ?='ambiguous' THEN ? ELSE 'pending' END,next_at=CASE WHEN version=? THEN ${DB_NOW}+? ELSE 0 END,attempts=CASE WHEN version=? THEN MAX(0,attempts-?) ELSE 0 END,last_error=? WHERE proposal_id=? AND version${attempted ? ">=" : "="}? AND state=? AND message_id IS ? AND delivered_version=? AND ${LEASE} RETURNING state,version`,
    )
      .bind(
        job.version,
        state,
        state,
        job.version,
        delay * 1000,
        job.version,
        attempted && reason === "rate_limited" ? 1 : 0,
        diagnostic,
        job.proposal_id,
        job.version,
        attempted ? "sending" : "pending",
        job.message_id,
        job.delivered_version,
        token,
      )
      .first();
    if (!saved) return { state: "lease_lost" };
    if (reason !== "rate_limited" && preparation && saved.state === "pending") {
      // Shared outages and provider deadlines gate the queue, not each member.
      const scheduled = await env.DB.prepare(
        `UPDATE telegram_control SET next_at=MAX(next_at,${DB_NOW}+?) WHERE id=1 AND ${LEASE}`,
      )
        .bind(delay * 1000, token)
        .run();
      if (scheduled.meta.changes !== 1) return { state: "lease_lost" };
    }
    if (["permission_denied", "chat_not_authorized"].includes(reason) && control.paused === 2) {
      const paused = await env.DB.prepare(`UPDATE telegram_control SET paused=1 WHERE id=1 AND paused=2 AND ${LEASE}`)
        .bind(token)
        .run();
      if (paused.meta.changes !== 1) return { state: "lease_lost" };
    } else if (["permission_denied", "chat_not_authorized"].includes(reason) && saved.version === job.version) {
      const paused = await env.DB.prepare(
        `UPDATE telegram_control SET paused=1 WHERE id=1 AND ${LEASE} AND EXISTS(SELECT 1 FROM ${queue} WHERE proposal_id=? AND version=? AND state='blocked' AND last_error=?)`,
      )
        .bind(token, job.proposal_id, job.version, diagnostic)
        .run();
      if (paused.meta.changes !== 1) return { state: "superseded" };
    }
    return { state: saved.state };
  } finally {
    // An expired holder cannot release a replacement lease or change its pacing.
    await env.DB.prepare(
      `UPDATE telegram_control SET lease_until=0,lease_token=NULL,next_at=MAX(next_at,${DB_NOW}+3200) WHERE id=1 AND ${LEASE}`,
    )
      .bind(token)
      .run();
  }
}
async function cleanup(env, now) {
  await env.DB.prepare("DELETE FROM proposal_instances WHERE starts_at<?")
    .bind(new Date(now.getTime() - 30 * 86400000).toISOString())
    .run();
}
export default { configured, enqueue, enqueueWithdrawal, readProposal, status, message, drain, cleanup };
