import { createLocalJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify } from "jose";
import { backendConfig } from "./config.mjs";
import Accounts from "./account.mjs";
const REPO = "mbarisione/GuildBase",
  ISSUER = "https://token.actions.githubusercontent.com";
const CLOCK = "(CAST(strftime('%s','now') AS INTEGER)*1000)",
  ACTIVE = "state IN ('queued','running')";
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
function fail(status, message) {
  throw Object.assign(Error(message), { status });
}
let keyCache = { at: 0, keys: [] };
async function pipelineIdentity(request, env) {
  env = backendConfig(env, "collection");
  let phase = "token";
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1];
  try {
    if (!token || token.length > 12000) throw Error();
    // Decoding is only an early rejection filter. No identity is accepted until
    // jwtVerify authenticates these exact bytes with the pinned issuer's keys.
    const header = decodeProtectedHeader(token),
      claims = decodeJwt(token);
    phase = "claims";
    const ref = "refs/heads/" + env.COLLECTION_REF,
      aud = new URL(env.APP_URL).origin + "/collection",
      now = Date.now() / 1000;
    if (
      header.alg !== "RS256" ||
      typeof header.kid !== "string" ||
      !header.kid ||
      claims.iss !== ISSUER ||
      claims.aud !== aud ||
      claims.repository !== REPO ||
      String(claims.repository_id) !== "1477827028" ||
      String(claims.repository_owner_id) !== "161491242" ||
      claims.ref !== ref ||
      claims.workflow_ref !== REPO + "/.github/workflows/update.yml@" + ref ||
      !["schedule", "workflow_dispatch"].includes(claims.event_name) ||
      !/^\d+$/.test(String(claims.run_id)) ||
      !Number.isFinite(claims.exp) ||
      !Number.isFinite(claims.iat) ||
      !(claims.exp > now && claims.exp > claims.iat && claims.iat <= now + 30 && claims.exp - claims.iat <= 600) ||
      (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now + 30))
    )
      throw Error();
    phase = "keys";
    let keys = env.TEST_COLLECTION_KEYS;
    if (!keys) {
      if (Date.now() - keyCache.at > 3600000 || !keyCache.keys.some((k) => k.kid === header.kid)) {
        const r = await fetch(ISSUER + "/.well-known/jwks", {
          signal: AbortSignal.timeout(10000),
          cf: { cacheTtl: 3600 },
        });
        if (!r.ok) throw Error();
        keyCache = { at: Date.now(), keys: (await r.json()).keys };
      }
      keys = keyCache.keys;
    }
    if (!Array.isArray(keys) || !keys.some((k) => k.kid === header.kid && k.kty === "RSA")) throw Error();
    phase = "signature";
    await jwtVerify(token, createLocalJWKSet({ keys }), {
      issuer: ISSUER,
      audience: aud,
      algorithms: ["RS256"],
      requiredClaims: [
        "iss",
        "aud",
        "exp",
        "iat",
        "repository",
        "repository_id",
        "repository_owner_id",
        "ref",
        "workflow_ref",
        "event_name",
        "run_id",
      ],
      currentDate: new Date(now * 1000),
      // Preserve 30 seconds for nbf/future iat. The explicit checks above keep
      // expiration strict (no grace) and lifetime at most 600 seconds.
      clockTolerance: 30,
    });
    return String(claims.run_id);
  } catch (_) {
    fail(401, "Identit\u00e0 della raccolta non verificata (" + phase + ").");
  }
}
async function current(env) {
  return env.DB.prepare("SELECT * FROM collection_job WHERE id=1").first();
}
function publicJob(job) {
  return job
    ? {
        request_id: job.request_id,
        run_id: job.run_id,
        state: job.state,
        requested_at: job.requested_at,
        observed_at: job.observed_at,
        finished_at: job.finished_at,
        error: job.error,
      }
    : null;
}
async function expire(env) {
  await env.DB.prepare(
    `UPDATE collection_job SET state='failed',error='Tempo massimo della raccolta superato. Ultimi dati conservati.' WHERE id=1 AND ${ACTIVE} AND lease_until<=${CLOCK}`,
  ).run();
}
async function create(env, runId = null) {
  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(`INSERT INTO collector_metadata(key,value_json)
    SELECT 'collection-result:'||request_id,json_object('request_id',request_id,'run_id',run_id,'state',state,'requested_at',requested_at,'observed_at',observed_at,'finished_at',finished_at,'error',error)
    FROM collection_job WHERE id=1 AND state IN ('succeeded','failed')
    ON CONFLICT(key) DO NOTHING`),
  ];
  statements.push(
    env.DB.prepare(
      `INSERT INTO collection_job(id,request_id,run_id,state,requested_at,lease_until,error,retry_at) VALUES(1,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'),${CLOCK}+2100000,'',0) ON CONFLICT(id) DO UPDATE SET request_id=excluded.request_id,run_id=excluded.run_id,state=excluded.state,requested_at=excluded.requested_at,lease_until=excluded.lease_until,finished_at=NULL,error='',retry_at=0 WHERE (collection_job.state NOT IN ('queued','running') OR collection_job.lease_until<=${CLOCK}) AND collection_job.retry_at<=${CLOCK} RETURNING *`,
    ).bind(id, runId, runId ? "running" : "queued"),
  );
  const result = await env.DB.batch(statements);
  return result[1].meta.changes === 1 ? current(env) : null;
}
async function dispatch(env, job) {
  try {
    const response = await (env.TEST_COLLECTION_FETCH || fetch)(
      "https://api.github.com/repos/" + REPO + "/actions/workflows/update.yml/dispatches",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + env.GITHUB_COLLECTION_TOKEN,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "MAGAZ-collector",
        },
        body: JSON.stringify({
          ref: env.COLLECTION_REF,
          inputs: { target: env.GUILDBASE_ENV === "test" ? "test" : "production", request_id: job.request_id },
        }),
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!response.ok && response.status < 500) {
      const rate =
        response.status === 429 || (response.status === 403 && response.headers.get("X-RateLimit-Remaining") === "0");
      const delay = rate ? Math.max(60, Number(response.headers.get("Retry-After")) || 60) * 1000 : 0;
      await env.DB.prepare(
        `UPDATE collection_job SET state='failed',error=?,retry_at=${CLOCK}+? WHERE id=1 AND request_id=? AND run_id IS NULL AND state='queued' AND lease_until>${CLOCK}`,
      )
        .bind(
          rate
            ? "GitHub temporaneamente al limite. Riprova più tardi."
            : "Avvio raccolta non riuscito (GitHub HTTP " + response.status + ").",
          delay,
          job.request_id,
        )
        .run();
    }
    // An ambiguous dispatch is never blindly repeated. The workflow can still claim
    // this request; expiry gives a bounded recovery path if no runner arrives.
  } catch (_) {
    /* Preserve queued identity until a signed claim or expiry. */
  }
}
async function requestRefresh(env, ctx) {
  env = backendConfig(env, "collection");
  if (!env.GITHUB_COLLECTION_TOKEN) fail(503, "Avvio raccolta non configurato.");
  await expire(env);
  const won = await create(env),
    job = won || (await current(env));
  if (!won && job?.retry_at > Date.now()) fail(503, job.error);
  if (won) {
    const task = dispatch(env, won);
    if (ctx?.waitUntil) ctx.waitUntil(task);
    else await task;
  }
  return { job: publicJob(won || job), shared: !won };
}
async function claim(env, runId, requested, createdAt = null) {
  await expire(env);
  let job = await current(env);
  if (
    !requested &&
    job?.finished_at &&
    Number.isFinite(Date.parse(createdAt)) &&
    Date.parse(createdAt) <= Date.parse(job.finished_at)
  )
    return { collect: false, job: publicJob(job) };
  if (requested && job?.request_id !== requested) return { collect: false, job: publicJob(job) };
  if (!requested && (!job || !["queued", "running"].includes(job.state))) {
    const won = await create(env, runId);
    if (won) return { collect: true, job: publicJob(won) };
    job = await current(env);
  }
  if (!job) return { collect: false };
  if (job.state === "running") return { collect: false, job: publicJob(job) };
  if (job.state !== "queued") return { collect: false, job: publicJob(job) };
  const changed = await env.DB.prepare(
    `UPDATE collection_job SET state='running',run_id=?,lease_until=${CLOCK}+1800000 WHERE id=1 AND request_id=? AND state='queued' AND run_id IS NULL AND lease_until>${CLOCK} RETURNING *`,
  )
    .bind(runId, job.request_id)
    .first();
  return { collect: !!changed, job: publicJob(changed || (await current(env))) };
}
async function finish(env, runId, body) {
  if (typeof body.success !== "boolean") fail(400, "Esito raccolta non valido.");
  const job = await current(env);
  if (job?.request_id !== body.request_id || job.run_id !== runId)
    fail(409, "Raccolta superata da una nuova richiesta.");
  if (job.state === "succeeded") return { job: publicJob(job) };
  const guard = `EXISTS(SELECT 1 FROM collection_job WHERE id=1 AND request_id=? AND run_id=? AND state='running' AND lease_until>${CLOCK})`,
    values = [job.request_id, runId],
    statements = [];
  if (body.success) {
    if (
      !Number.isFinite(Date.parse(body.observed_at)) ||
      Date.parse(body.observed_at) < Date.parse(job.requested_at) - 1000
    )
      fail(400, "Rilevazione non valida.");
    if (env.GUILDBASE_ENV === "test") {
      if (!Array.isArray(body.snapshots) || body.snapshots.length < 2 || body.snapshots.length > 3)
        fail(400, "Snapshot mancanti.");
      const site = body.snapshots.find((s) => s.name === "site.json"),
        parsed = JSON.parse(site?.body || "null");
      if (
        !parsed?.members?.length ||
        !["ok", "partial"].includes(parsed.scan?.status) ||
        parsed.last_success_at !== body.observed_at
      )
        fail(400, "Snapshot inutilizzabile.");
      statements.push(
        env.DB.prepare(
          `INSERT INTO collector_metadata(key,value_json) SELECT 'collection-snapshot:observed',? WHERE ${guard} ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json`,
        ).bind(JSON.stringify(body.observed_at), ...values),
      );
      statements.push(
        env.DB.prepare(
          `DELETE FROM collector_metadata WHERE key LIKE 'collection-snapshot:%' AND key<>'collection-snapshot:observed' AND ${guard}`,
        ).bind(...values),
      );
      for (const snapshot of body.snapshots) {
        if (
          !/^(site|dashboard)\.json$|^craftables\.[a-f0-9]{12}\.json$/.test(snapshot.name) ||
          typeof snapshot.body !== "string" ||
          new TextEncoder().encode(snapshot.body).length > 1800000
        )
          fail(400, "Snapshot fuori limite.");
        JSON.parse(snapshot.body);
        statements.push(
          env.DB.prepare(
            `INSERT INTO collector_metadata(key,value_json) SELECT ?,? WHERE ${guard} ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json`,
          ).bind("collection-snapshot:" + snapshot.name, snapshot.body, ...values),
        );
      }
    } else {
      const response = await (env.TEST_COLLECTION_FETCH || fetch)(
        "https://mbarisione.github.io/GuildBase/data/site.json?collection=" + encodeURIComponent(job.request_id),
        { headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(15000), cf: { cacheTtl: 0 } },
      );
      if (!response.ok || (await response.json()).last_success_at !== body.observed_at)
        fail(503, "Pubblicazione non ancora verificata.");
    }
  }
  statements.push(
    env.DB.prepare(`INSERT INTO _checks(ok) SELECT CASE WHEN ${guard} THEN 1 ELSE 0 END`).bind(...values),
  );
  statements.push(
    env.DB.prepare(
      `UPDATE collection_job SET state=?,observed_at=COALESCE(?,observed_at),error=?,finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=1 AND request_id=? AND run_id=? AND state='running' AND lease_until>${CLOCK}`,
    ).bind(
      body.success ? "succeeded" : "failed",
      body.success ? body.observed_at : null,
      body.success ? "" : "Raccolta o pubblicazione non riuscita. Ultimi dati conservati.",
      ...values,
    ),
  );
  statements.push(
    env.DB.prepare(
      `INSERT INTO _checks(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM collection_job WHERE id=1 AND request_id=? AND run_id=? AND lease_until>${CLOCK}) THEN 1 ELSE 0 END`,
    ).bind(...values),
  );
  statements.push(env.DB.prepare("DELETE FROM _checks"));
  const results = await env.DB.batch(statements);
  const ack = results[results.length - 3];
  if (ack.meta.changes !== 1) fail(409, "Raccolta non più attiva.");
  return { job: publicJob(await current(env)) };
}
async function status(env, requestId = null) {
  await expire(env);
  let job = await current(env);
  if (
    job?.state === "running" &&
    job.run_id &&
    env.GITHUB_COLLECTION_TOKEN &&
    Date.now() - Date.parse(job.requested_at) > 90000
  ) {
    // Shared, short-lived probe gate: status polling by several members does not
    // multiply GitHub requests. A network failure leaves the existing lease intact.
    const probe = await env.DB.prepare(
      `INSERT INTO collector_metadata(key,value_json) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json WHERE CAST(value_json AS INTEGER)<${CLOCK}-30000 RETURNING key`,
    )
      .bind("collection-probe:" + job.request_id, String(Date.now()))
      .first();
    if (probe)
      try {
        const response = await (env.TEST_COLLECTION_FETCH || fetch)(
          "https://api.github.com/repos/" + REPO + "/actions/runs/" + job.run_id,
          {
            headers: {
              Authorization: "Bearer " + env.GITHUB_COLLECTION_TOKEN,
              Accept: "application/vnd.github+json",
              "User-Agent": "MAGAZ-collector",
            },
            signal: AbortSignal.timeout(10000),
          },
        );
        if (response.ok) {
          const run = await response.json();
          if (String(run.id) === job.run_id && run.status === "completed") {
            await env.DB.prepare(
              `UPDATE collection_job SET state='failed',finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),error='Conferma della raccolta non riuscita. Ultimi dati conservati; riprova.' WHERE id=1 AND request_id=? AND run_id=? AND state='running' AND lease_until>${CLOCK}`,
            )
              .bind(job.request_id, job.run_id)
              .run();
          }
        }
      } catch (_) {
        /* Bounded client recovery remains available while offline. */
      }
  }
  job = await current(env);
  if (!requestId || job?.request_id === requestId) return { job: publicJob(job) };
  if (!/^[a-f0-9-]{36}$/.test(requestId)) fail(400, "Identificativo raccolta non valido.");
  const receipt = await env.DB.prepare("SELECT value_json FROM collector_metadata WHERE key=?")
    .bind("collection-result:" + requestId)
    .first();
  if (!receipt) fail(409, "Esito della raccolta non disponibile. Riprova per verificare la raccolta attiva.");
  return { job: JSON.parse(receipt.value_json) };
}
async function snapshotResponse(env, name, headers) {
  if (
    env.COLLECTION_ENABLED !== "true" ||
    env.GUILDBASE_ENV !== "test" ||
    !/^(site|dashboard)\.json$|^craftables\.[a-f0-9]{12}\.json$/.test(name)
  )
    return null;
  const row = await env.DB.prepare("SELECT value_json FROM collector_metadata WHERE key=?")
    .bind("collection-snapshot:" + name)
    .first();
  if (!row) return null;
  const bytes = new TextEncoder().encode(row.value_json),
    digest = await crypto.subtle.digest("SHA-256", bytes),
    etag =
      '"' +
      Array.from(new Uint8Array(digest))
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("") +
      '"';
  return new Response(headers?.get("If-None-Match") === etag ? null : row.value_json, {
    status: headers?.get("If-None-Match") === etag ? 304 : 200,
    headers: { "Content-Type": "application/json; charset=utf-8", ETag: etag },
  });
}
async function cleanup(env, now = new Date()) {
  if (env.COLLECTION_ENABLED !== "true") return;
  const cutoff = new Date(now - 30 * 86400000).toISOString();
  await env.DB.prepare(
    "DELETE FROM collector_metadata WHERE key LIKE 'collection-result:%' AND json_extract(value_json,'$.requested_at')<?",
  )
    .bind(cutoff)
    .run();
  await env.DB.prepare(
    `DELETE FROM collector_metadata WHERE key LIKE 'collection-probe:%' AND CAST(value_json AS INTEGER)<${CLOCK}-86400000`,
  ).run();
  await env.DB.prepare(
    "DELETE FROM collector_metadata WHERE key LIKE 'collection-snapshot:%' AND EXISTS(SELECT 1 FROM collector_metadata stamp WHERE stamp.key='collection-snapshot:observed' AND json_extract(stamp.value_json,'$')<?)",
  )
    .bind(cutoff)
    .run();
}
async function publishedVersion(env) {
  if (env.COLLECTION_ENABLED !== "true" || env.GUILDBASE_ENV === "test") return null;
  const job = await current(env);
  return job?.observed_at || null;
}
async function route(request, env, ctx) {
  env = backendConfig(env, "collection");
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/collection/")) return null;
  try {
    if (env.COLLECTION_ENABLED !== "true") fail(503, "Aggiornamento Blizzard non ancora configurato.");
    if (path.startsWith("/collection/pipeline/")) {
      if (request.method !== "POST") fail(405, "Metodo non supportato.");
      const runId = await pipelineIdentity(request, env),
        raw = await request.text();
      if (raw.length > 5500000) fail(413, "Snapshot fuori limite.");
      const body = JSON.parse(raw);
      if (path === "/collection/pipeline/claim")
        return json(await claim(env, runId, body.request_id || null, body.created_at || null));
      if (path === "/collection/pipeline/finish") return json(await finish(env, runId, body));
      fail(404, "Operazione non disponibile.");
    }
    const actor = await Accounts.authorize(request, env);
    if (!(await Accounts.owned(env, actor)).length) fail(403, "È richiesto un personaggio verificato del roster.");
    if (path === "/collection/refresh" && request.method === "POST") return json(await requestRefresh(env, ctx), 202);
    if (path === "/collection/status" && request.method === "GET") {
      return json(await status(env, new URL(request.url).searchParams.get("request_id")));
    }
    fail(405, "Metodo non supportato.");
  } catch (error) {
    return json(
      { error: error.status ? error.message : "Aggiornamento non disponibile. Ultimi dati conservati." },
      error.status || 503,
    );
  }
}
export default {
  route,
  requestRefresh,
  claim,
  finish,
  status,
  pipelineIdentity,
  snapshotResponse,
  publishedVersion,
  cleanup,
};
