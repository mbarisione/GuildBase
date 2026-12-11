// Seeds a Battle.net account with a live session straight into the database, so
// tests can act as an authenticated account without any network or OAuth flow.
//
// What the Worker needs from a fixture account (see backend/src/modules/accounts/application/session.ts and domain/constants.ts):
// - cookie `__Host-guildbase-session=<64 hex>`; only sha256(token) is stored.
// - `X-GuildBase-CSRF` header equal to account_sessions.csrf_token on non-GET requests.
// - an `Origin` header equal to the request URL origin on every request carrying a session.
// - participants + accounts + participant_characters, so the account actor id is the participant id.
// - active, unexpired ownership_proofs. `refreshOwnership` returns early without
//   an `account_tokens` row, so no ownership_status row is needed and nothing
//   ever reaches Battle.net.
// - organizer=true adds an account_roles row; the Worker env must also set ORGANIZERS_ENABLED='true'.
import crypto from 'node:crypto';

const COOKIE = '__Host-guildbase-session';
const DAY = 86400000;
const sha256 = async value =>
  Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))).toString('hex');

// Returns { id, accountId, nickname, token, cookie, csrf, characterIds, headers(origin, method) }.
// `id` is the participant id (the actor id used by bookings and audit rows).
// Sessions and proofs live for `ttlMs` (default 30 days) from `now`.
export async function seedAccount(db, { id, nickname = id, characterIds = [], now = new Date(), organizer = false, ttlMs = 30 * DAY }) {
  const accountId = 'acct-' + id,
    token = crypto.randomBytes(32).toString('hex'),
    csrf = 'csrf-' + crypto.randomBytes(8).toString('hex'),
    created = now.toISOString(),
    expires = new Date(now.getTime() + ttlMs).toISOString();
  await db.batch([
    db.prepare('INSERT INTO participants VALUES (?,?,?,?)').bind(id, nickname, 'fixture-' + crypto.randomBytes(16).toString('hex'), created),
    db.prepare('INSERT INTO accounts VALUES (?,?,?,?,?,?,?,NULL)').bind(accountId, 'https://oauth.battle.net', 'fixture-' + id, id, nickname, created, created),
    db.prepare('INSERT INTO account_preferences(account_id,selected_ids,main_id) VALUES (?,?,?)').bind(accountId, JSON.stringify(characterIds), characterIds[0] ?? null),
    db.prepare('INSERT INTO account_sessions VALUES (?,?,?,?,?,?)').bind(await sha256(token), 'sess-' + id, accountId, csrf, created, expires),
    ...characterIds.map(character => db.prepare('INSERT INTO participant_characters VALUES (?,?)').bind(id, character)),
    ...characterIds.map(character => db.prepare('INSERT INTO ownership_proofs VALUES (?,?,?,?,1)').bind(accountId, character, created, expires)),
    ...(organizer ? [db.prepare("INSERT INTO account_roles VALUES (?,'organizer')").bind(accountId)] : []),
  ]);
  return {
    id,
    accountId,
    nickname,
    token,
    cookie: COOKIE + '=' + token,
    csrf,
    characterIds,
    // Same-origin request headers for this user; CSRF is added for non-GET methods.
    headers(origin, method = 'GET') {
      return { Origin: origin, Cookie: this.cookie, ...(method === 'GET' ? {} : { 'X-GuildBase-CSRF': csrf }) };
    },
  };
}

// Adds another live session (a second device) to an account created by seedAccount.
// Returns { token, cookie, csrf, headers(origin, method) } with its own token and CSRF value.
export async function seedSession(db, accountId, { now = new Date(), ttlMs = 30 * DAY } = {}) {
  const token = crypto.randomBytes(32).toString('hex'),
    csrf = 'csrf-' + crypto.randomBytes(8).toString('hex');
  await db
    .prepare('INSERT INTO account_sessions VALUES (?,?,?,?,?,?)')
    .bind(await sha256(token), 'sess-' + crypto.randomBytes(8).toString('hex'), accountId, csrf, now.toISOString(), new Date(now.getTime() + ttlMs).toISOString())
    .run();
  return {
    token,
    cookie: COOKIE + '=' + token,
    csrf,
    headers(origin, method = 'GET') {
      return { Origin: origin, Cookie: this.cookie, ...(method === 'GET' ? {} : { 'X-GuildBase-CSRF': csrf }) };
    },
  };
}
