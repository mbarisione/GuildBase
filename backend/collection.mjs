import Accounts from "./account.mjs";
const REPO = "mbarisione/GuildBase",
  ISSUER = "https://token.actions.githubusercontent.com";
const CLOCK = "(CAST(strftime('%s','now') AS INTEGER)*1000)",
  ACTIVE = "state IN ('queued','running')";
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
function fail(status, message, code) {
  throw Object.assign(Error(message), { status, code });
}
const decode = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const sha256Hex = async (body) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body))))
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
let keyCache = { at: 0, keys: [] };
async function pipelineIdentity(request, env) {
  let phase = "token";
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1];
  try {
    if (!token || token.length > 12000) throw Error();
    const parts = token.split(".");
    if (parts.length !== 3) throw Error();
    const header = JSON.parse(new TextDecoder().decode(decode(parts[0]))),
      claims = JSON.parse(new TextDecoder().decode(decode(parts[1])));
    phase = "claims";
    const ref = "refs/heads/" + (env.COLLECTION_REF || "main"),
      aud = new URL(env.APP_URL).origin + "/collection",
      now = Date.now() / 1000;
    if (
      header.alg !== "RS256" ||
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
      !(claims.exp > now && claims.iat <= now + 30 && claims.exp - claims.iat <= 600) ||
      claims.nbf > now + 30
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
    const jwk = keys.find((k) => k.kid === header.kid && k.kty === "RSA");
    if (!jwk) throw Error();
    phase = "signature";
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
      "verify",
    ]);
    if (
      !(await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key,
        decode(parts[2]),
        new TextEncoder().encode(parts[0] + "." + parts[1]),
      ))
    )
      throw Error();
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
function expireStmt(env) {
  return env.DB.prepare(
    `UPDATE collection_job SET state='failed',error='Tempo massimo della raccolta superato. Ultimi dati conservati.' WHERE id=1 AND ${ACTIVE} AND lease_until<=${CLOCK}`,
  );
}
async function expire(env) {
  await expireStmt(env).run();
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
  if (result[1].meta.changes !== 1) return null;
  return result[1].results?.[0] || (await current(env));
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
          ref: env.COLLECTION_REF || "main",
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
  const [, jobRow] = await env.DB.batch([expireStmt(env), env.DB.prepare("SELECT * FROM collection_job WHERE id=1")]);
  let job = jobRow.results?.[0] || null;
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
  const job = await env.DB.prepare(
    `SELECT *,lease_until>${CLOCK} AS lease_active FROM collection_job WHERE id=1`,
  ).first();
  if (job?.request_id !== body.request_id || job.run_id !== runId)
    fail(409, "Raccolta superata da una nuova richiesta.");
  if (job.state === "succeeded") return { job: publicJob(job) };
  if (job.state !== "running" || !job.lease_active) fail(409, "Raccolta non pi? attiva.");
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
        statements.push(
          env.DB.prepare(
            `INSERT INTO collector_metadata(key,value_json) SELECT ?,? WHERE ${guard} ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json`,
          ).bind("collection-snapshot:etag:" + snapshot.name, '"' + (await sha256Hex(snapshot.body)) + '"', ...values),
        );
      }
    } else {
      let response, published;
      try {
        response = await (env.TEST_COLLECTION_FETCH || fetch)(
          "https://mbarisione.github.io/GuildBase/data/site.json?collection=" + encodeURIComponent(job.request_id),
          {
            headers: { "Cache-Control": "no-cache" },
            redirect: "error",
            signal: AbortSignal.timeout(15000),
            cf: { cacheTtl: 0 },
          },
        );
      } catch (_) {
        fail(503, "Verifica Pages temporaneamente non disponibile.", "pages_fetch_failed");
      }
      if (!response.ok)
        fail(
          503,
          "Verifica Pages temporaneamente non disponibile.",
          response.status === 429 || response.status >= 500 ? "pages_fetch_failed" : "pages_unavailable",
        );
      try {
        published = await response.json();
      } catch (_) {
        fail(503, "Risposta Pages non valida.", "pages_invalid");
      }
      const observed = published?.last_success_at;
      if (typeof observed !== "string" || !Number.isFinite(Date.parse(observed)))
        fail(503, "Risposta Pages non valida.", "pages_invalid");
      if (observed !== body.observed_at) {
        if (Date.parse(observed) > Date.parse(body.observed_at))
          fail(409, "Pubblicazione superata da una rilevazione successiva.");
        fail(503, "Pages mostra ancora la rilevazione precedente.", "pages_stale");
      }
    }
  }
  // D1 batch is transactional. The fences deliberately abort the whole batch
  // if eligibility is lost between snapshot writes and acknowledgement.
  statements.unshift(
    env.DB.prepare(`INSERT INTO _checks(ok) SELECT CASE WHEN ${guard} THEN 1 ELSE 0 END`).bind(...values),
  );
  statements.push(
    env.DB.prepare(
      `UPDATE collection_job SET state=?,observed_at=COALESCE(?,observed_at),error=?,finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=1 AND request_id=? AND run_id=? AND state='running' AND lease_until>${CLOCK} RETURNING *`,
    ).bind(
      body.success ? "succeeded" : "failed",
      body.success ? body.observed_at : null,
      body.success ? "" : "Raccolta o pubblicazione non riuscita. Ultimi dati conservati.",
      ...values,
    ),
  );
  statements.push(
    env.DB.prepare(
      `INSERT INTO _checks(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM collection_job WHERE id=1 AND request_id=? AND run_id=? AND state=? AND lease_until>${CLOCK}) THEN 1 ELSE 0 END`,
    ).bind(...values, body.success ? "succeeded" : "failed"),
  );
  statements.push(env.DB.prepare("DELETE FROM _checks"));
  let results;
  try {
    results = await env.DB.batch(statements);
  } catch (_) {
    let latest;
    try {
      latest = await env.DB.prepare(
        `SELECT *,lease_until>${CLOCK} AS lease_active FROM collection_job WHERE id=1`,
      ).first();
    } catch (_) {
      fail(503, "Conferma della raccolta non disponibile. Ultimi dati conservati.", "persistence_failed");
    }
    const same = latest?.request_id === job.request_id && latest.run_id === runId;
    if (same && latest.state === "succeeded") return { job: publicJob(latest) };
    if (!same || latest.state !== "running" || !latest.lease_active) fail(409, "Raccolta non pi? attiva.");
    fail(503, "Conferma della raccolta non disponibile. Ultimi dati conservati.", "persistence_failed");
  }
  const updated = results[results.length - 3];
  if (updated.meta.changes !== 1) fail(409, "Raccolta non pi? attiva.");
  return { job: publicJob(updated.results?.[0] || (await current(env))) };
}
async function status(env, requestId = null) {
  const [, jobRow] = await env.DB.batch([expireStmt(env), env.DB.prepare("SELECT * FROM collection_job WHERE id=1")]);
  let job = jobRow.results?.[0] || null,
    updated = false;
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
            updated = true;
          }
        }
      } catch (_) {
        /* Bounded client recovery remains available while offline. */
      }
  }
  // Re-read only when the probe actually changed the row; polling clients otherwise
  // keep the single batched read they started with.
  if (updated) job = await current(env);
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
  // ETags are computed once at publish time, so revalidating clients skip both the
  // multi-MB blob read and the per-request hash. Rows published before this change
  // fall back to hashing on read.
  const match = headers?.get("If-None-Match");
  if (match) {
    const cached = await env.DB.prepare("SELECT value_json FROM collector_metadata WHERE key=?")
      .bind("collection-snapshot:etag:" + name)
      .first();
    if (cached?.value_json === match)
      return new Response(null, {
        status: 304,
        headers: { "Content-Type": "application/json; charset=utf-8", ETag: match },
      });
  }
  // Re-read both fields in one SQLite statement: publication between the small
  // validator read and this body read must not pair two different versions.
  const row = await env.DB.prepare(
    "SELECT body.value_json,tag.value_json AS etag FROM collector_metadata body LEFT JOIN collector_metadata tag ON tag.key=? WHERE body.key=?",
  )
    .bind("collection-snapshot:etag:" + name, "collection-snapshot:" + name)
    .first();
  if (!row) return null;
  const etag = row.etag || '"' + (await sha256Hex(row.value_json)) + '"';
  return new Response(match === etag ? null : row.value_json, {
    status: match === etag ? 304 : 200,
    headers: { "Content-Type": "application/json; charset=utf-8", ETag: etag },
  });
}
async function cleanup(env, now = new Date()) {
  if (env.COLLECTION_ENABLED !== "true") return;
  // worker.mjs invokes this on every request; the json_extract scans below are
  // unindexed, so a shared gate bounds them to one run per hour across all isolates.
  const gate = await env.DB.prepare(
    `INSERT INTO collector_metadata(key,value_json) VALUES('collection-cleanup',?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json WHERE CAST(value_json AS INTEGER)<${CLOCK}-3600000 RETURNING key`,
  )
    .bind(String(now.getTime()))
    .first();
  if (!gate) return;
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
      {
        error: error.status ? error.message : "Aggiornamento non disponibile. Ultimi dati conservati.",
        ...(["pages_stale", "pages_fetch_failed", "pages_unavailable", "pages_invalid", "persistence_failed"].includes(
          error.code,
        )
          ? { code: error.code }
          : {}),
      },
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
