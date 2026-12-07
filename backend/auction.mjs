import Accounts from "./account.mjs";
import { MARKET } from "./auction-config.mjs";
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const validId = (id) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const stamp = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.now() + 300000;
const whole = (value) => Number.isSafeInteger(value) && value >= 0;
const reply = (value) =>
  new Response(JSON.stringify(value), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const key = (id) => "quote:" + MARKET.house_key + ":" + id;
async function cached(env, key) {
  const row = await env.DB.prepare("SELECT * FROM auction_cache WHERE key=?").bind(key).first();
  return row ? { ...row, data: JSON.parse(row.value) } : null;
}
async function put(env, key, data, now, failed = false) {
  await env.DB.prepare(
    "INSERT INTO auction_cache VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,checked_at=excluded.checked_at,failed=excluded.failed",
  )
    .bind(key, JSON.stringify(data), now.toISOString(), failed ? 1 : 0)
    .run();
}
// Transient failures must not hide a recovered provider for fifteen minutes.
// Successful quotes keep the normal freshness interval; Retry-After is also
// enforced by the shared gate before any outbound request.
const fresh = (row, now) =>
  row && now.getTime() - Date.parse(row.checked_at) < (row.failed === 1 ? 60000 : MARKET.fresh_ms);
async function diagnostic(env, path, reason, status = null) {
  await put(
    env,
    "diagnostic:" + MARKET.house_key,
    { path: path.split("?")[0], reason, http_status: status, observed_at: new Date().toISOString() },
    new Date(),
    true,
  );
}
async function upstream(env, path, budget, binary = false) {
  // D1 is the shared throttle across isolates. Reserve the next slot atomically;
  // no Blizzard credentials, cookies or headers are forwarded to this provider.
  const now = Date.now();
  const gate = await env.DB.prepare(
    "INSERT INTO auction_gate VALUES (1,?) ON CONFLICT(id) DO UPDATE SET next_at=MAX(auction_gate.next_at,?)+1100 WHERE auction_gate.next_at<=? RETURNING next_at",
  )
    .bind(now + 1100, now, now + (binary ? 0 : 2200))
    .first();
  if (!gate) throw Error("provider_backoff");
  const delay = gate.next_at - 1100 - now;
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  const remaining = (budget?.deadline ?? Date.now() + 30000) - Date.now();
  if (remaining <= 0) {
    await diagnostic(env, path, "budget_exhausted");
    throw Error("provider_unavailable");
  }
  let response;
  try {
    response = await (env.TEST_AUCTION_FETCH || fetch)(MARKET.origin + path, {
      headers: { Accept: binary ? "image/jpeg,image/png,image/webp" : "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(20000, remaining)),
    });
  } catch (e) {
    await diagnostic(env, path, ["TimeoutError", "AbortError"].includes(e?.name) ? "timeout" : "network");
    throw Error("provider_unavailable");
  }
  if (!response.ok) {
    if (response.status === 429 || (response.status === 503 && (!binary || response.headers.has("Retry-After")))) {
      const value = response.headers.get("Retry-After");
      const seconds = Number(value);
      const retry = value
        ? Number.isFinite(seconds)
          ? Date.now() + Math.max(1, seconds) * 1000
          : Date.parse(value)
        : Date.now() + 60000;
      await env.DB.prepare("UPDATE auction_gate SET next_at=MAX(next_at,?) WHERE id=1")
        .bind(Number.isFinite(retry) ? retry : Date.now() + 60000)
        .run();
    }
    await diagnostic(env, path, "http", response.status);
    throw Error("provider_http_" + response.status);
  }
  if (binary) return response;
  try {
    return await response.json();
  } catch (e) {
    await diagnostic(
      env,
      path,
      ["TimeoutError", "AbortError"].includes(e?.name) ? "timeout" : "invalid_json",
      response.status,
    );
    throw Error("provider_unavailable");
  }
}
function house(data) {
  return (
    data &&
    data.house_key === MARKET.house_key &&
    data.house_id === MARKET.house_id &&
    data.region === MARKET.region &&
    data.house_type === MARKET.house_type &&
    data.name === MARKET.house_name
  );
}
async function verified(env, now, budget) {
  const old = await cached(env, "house:" + MARKET.house_key);
  if (fresh(old, now)) {
    if (old.failed) throw Error("market_not_verified");
    return;
  }
  try {
    const rows = await upstream(env, "/v1/houses", budget);
    if (!Array.isArray(rows) || !rows.some(house)) throw Error("market_mismatch");
    await put(env, "house:" + MARKET.house_key, { verified: true }, now);
  } catch (e) {
    await put(env, "house:" + MARKET.house_key, {}, now, true);
    throw e;
  }
}
function item(raw) {
  return raw && validId(raw.item_id) && typeof raw.name === "string" && raw.name.length > 0 && raw.name.length <= 200
    ? { id: raw.item_id, name: raw.name, has_icon: raw.has_icon === true }
    : null;
}
async function remember(env, items, now) {
  if (items.length)
    await env.DB.batch(
      items.map((m) =>
        env.DB.prepare(
          "INSERT INTO auction_cache VALUES (?,?,?,0) ON CONFLICT(key) DO UPDATE SET value=excluded.value,checked_at=excluded.checked_at,failed=0",
        ).bind("item:" + m.id, JSON.stringify(m), now.toISOString()),
      ),
    );
}
async function metadata(env, id, now, budget) {
  const old = await cached(env, "item:" + id);
  if (old) return old.data;
  const data = item(await upstream(env, "/v1/items/" + id, budget));
  if (!data || data.id !== id) fail(404, "Oggetto non trovato.");
  await remember(env, [data], now);
  return data;
}
async function search(env, q, now, budget) {
  const cacheKey = "search:" + q.toLowerCase(),
    old = await cached(env, cacheKey);
  if (fresh(old, now)) return { items: old.data, unavailable: old.failed === 1 };
  try {
    await verified(env, now, budget);
    const data = await upstream(env, "/v1/items/search?q=" + encodeURIComponent(q), budget);
    if (!Array.isArray(data)) throw Error("search_shape");
    const items = data
      .map(item)
      .filter(Boolean)
      .filter((m) => !/^\d+$/.test(q) || m.id === Number(q))
      .slice(0, 10);
    await remember(env, items, now);
    await put(env, cacheKey, items, now);
    return { items, unavailable: false };
  } catch (_) {
    await put(env, cacheKey, old?.data || [], now, true);
    return { items: old?.data || [], unavailable: true };
  }
}
function quote(row) {
  const m = item(row?.item),
    c = row?.current;
  if (!m || !c || !stamp(c.ts)) return null;
  const quantity = whole(c.quantity) ? c.quantity : null,
    price = whole(c.min_unit) && c.min_unit > 0 ? c.min_unit : null;
  return {
    ...m,
    copper: quantity === 0 ? null : price,
    quantity,
    observed_at: new Date(c.ts).toISOString(),
    kind: quantity === 0 ? "empty" : price !== null ? "listed" : "unknown",
  };
}
async function prices(env, items, now, budget) {
  const records = items.length
    ? (
        await env.DB.prepare("SELECT * FROM auction_cache WHERE key IN (" + items.map(() => "?").join(",") + ")")
          .bind(...items.map((m) => key(m.id)))
          .all()
      ).results
    : [];
  const old = new Map(
    records.map((row) => [Number(row.key.split(":").at(-1)), { ...row, data: JSON.parse(row.value) }]),
  );
  const writes = [];
  function save(id, value, failed = false) {
    const status = failed ? 1 : value.source_older ? 2 : 0;
    old.set(id, { data: value, checked_at: now.toISOString(), failed: status });
    writes.push(
      env.DB.prepare(
        `INSERT INTO auction_cache VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=CASE WHEN (COALESCE(json_extract(excluded.value,'$.observed_at'),'')>COALESCE(json_extract(auction_cache.value,'$.observed_at'),'')) OR (json_extract(auction_cache.value,'$.kind')='unknown' AND json_extract(excluded.value,'$.kind')<>'unknown' AND COALESCE(json_extract(excluded.value,'$.observed_at'),'')>=COALESCE(json_extract(auction_cache.value,'$.observed_at'),'')) THEN excluded.value ELSE auction_cache.value END,checked_at=MAX(auction_cache.checked_at,excluded.checked_at),failed=CASE WHEN excluded.checked_at>=auction_cache.checked_at THEN excluded.failed ELSE auction_cache.failed END`,
      ).bind(key(id), JSON.stringify(value), now.toISOString(), status),
    );
  }
  const needed = items.filter((m) => !fresh(old.get(m.id), now));
  if (needed.length) {
    try {
      await verified(env, now, budget);
      const data = await upstream(
        env,
        `/v1/houses/${MARKET.house_key}/market?ids=` + needed.map((m) => m.id).join(","),
        budget,
      );
      if (!house(data.house) || !stamp(data.as_of) || !Array.isArray(data.rows)) throw Error("market_mismatch");
      const received = new Map(
        data.rows.map((row) => {
          const q = quote(row);
          return [q?.id, q];
        }),
      );
      let confirmations = 0;
      for (const m of needed) {
        let value = received.get(m.id);
        const previous = old.get(m.id);
        // Missing market rows are unknown, not zero. Confirm absence with the
        // bounded per-item auction endpoint (never fetch the full auction house).
        if ((!value || Date.parse(value.observed_at) < Date.parse(data.as_of)) && confirmations++ < 3) {
          try {
            const empty = await upstream(env, `/v1/houses/${MARKET.house_key}/items/${m.id}/auctions`, budget);
            if (
              stamp(empty.as_of) &&
              empty.total_quantity === 0 &&
              empty.total_auctions === 0 &&
              Array.isArray(empty.rows) &&
              empty.rows.length === 0
            )
              value = {
                ...m,
                copper: null,
                quantity: 0,
                observed_at: new Date(empty.as_of).toISOString(),
                kind: "empty",
              };
          } catch (_) {}
        }
        if (!value) {
          save(
            m.id,
            previous?.data || { ...m, copper: null, quantity: null, observed_at: null, kind: "unknown" },
            true,
          );
          continue;
        }
        if (value.kind === "unknown" && previous?.data.kind && previous.data.kind !== "unknown") {
          save(m.id, previous.data, true);
          continue;
        }
        value.source_older = Date.parse(value.observed_at) < Date.parse(data.as_of);
        // Never move a source timestamp backwards or invent a new observation
        // merely because another 15-minute freshness check has run.
        if (
          previous?.data.observed_at &&
          previous.data.kind !== "unknown" &&
          Date.parse(value.observed_at) <= Date.parse(previous.data.observed_at)
        )
          value = { ...previous.data, source_older: !!value.source_older || !!previous.data.source_older };
        save(m.id, value);
      }
    } catch (_) {
      for (const m of needed) {
        const previous = old.get(m.id);
        save(m.id, previous?.data || { ...m, copper: null, quantity: null, observed_at: null, kind: "unknown" }, true);
      }
    }
  }
  if (writes.length) {
    await env.DB.batch(writes);
    const rows = (
      await env.DB.prepare("SELECT * FROM auction_cache WHERE key IN (" + items.map(() => "?").join(",") + ")")
        .bind(...items.map((m) => key(m.id)))
        .all()
    ).results;
    for (const row of rows) old.set(Number(row.key.split(":").at(-1)), { ...row, data: JSON.parse(row.value) });
  }
  const result = [];
  for (const m of items) {
    const row = old.get(m.id),
      value = row?.data || { ...m, copper: null, quantity: null, observed_at: null, kind: "unknown" };
    result.push({
      ...value,
      has_icon: value.has_icon ?? m.has_icon ?? null,
      from_cache: !needed.some((n) => n.id === m.id),
      stale:
        !!row?.failed ||
        !!value.source_older ||
        !value.observed_at ||
        now.getTime() - Date.parse(value.observed_at) > 90 * 60000,
      lookup_failed: row?.failed === 1,
      checked_at: row?.checked_at || null,
    });
  }
  return result;
}

function watchMatch(operator, previous, current, target) {
  if (current === null || current === undefined) return false;
  const qualifies = operator === "gte" ? current >= target : current <= target;
  if (!qualifies) return false;
  if (previous === null || previous === undefined) return true;
  return operator === "gte" ? previous < target : previous > target;
}

async function watchItems(env, accountId) {
  const rows = (
    await env.DB.prepare(
      "SELECT w.*,COALESCE(json_extract(c.value,'$.name'),'Item #'||w.item_id) AS item_name,CASE WHEN q.key IS NOT NULL THEN json_extract(q.value,'$.copper') ELSE w.last_price_copper END AS copper,json_extract(q.value,'$.observed_at') AS observed_at,json_extract(q.value,'$.quantity') AS quantity,json_extract(q.value,'$.kind') AS kind,q.failed AS quote_failed,q.checked_at AS quote_checked FROM auction_watches w LEFT JOIN auction_cache c ON c.key='item:'||w.item_id LEFT JOIN auction_cache q ON q.key='quote:'||?||':'||w.item_id WHERE w.account_id=? ORDER BY w.created_at,w.item_id",
    )
      .bind(String(MARKET.house_key), accountId)
      .all()
  ).results;
  return rows.map((row) => ({
    id: row.id,
    item_id: row.item_id,
    name: row.item_name,
    target_copper: row.target_copper,
    operator: row.operator,
    enabled: !!row.enabled,
    last_price_copper: row.last_price_copper,
    last_observed_at: row.last_observed_at,
    triggered_at: row.triggered_at,
    copper: row.copper === null ? null : Number(row.copper),
    observed_at: row.observed_at || row.last_observed_at || null,
    quantity: row.quantity ?? null,
    kind: row.kind || "unknown",
    stale: !!row.quote_failed || !row.observed_at || Date.now() - Date.parse(row.observed_at) > 90 * 60000,
  }));
}

async function checkWatches(env, now = new Date()) {
  const count = (await env.DB.prepare("SELECT COUNT(*) AS n FROM auction_watches WHERE enabled=1").first()).n;
  if (!count) return { checked: 0, triggered: 0 };
  const scanKey = "watch-scan:" + MARKET.house_key,
    prior = await cached(env, scanKey);
  const claim = await env.DB.prepare(
    "INSERT INTO auction_cache VALUES (?,?,?,0) ON CONFLICT(key) DO UPDATE SET checked_at=excluded.checked_at WHERE auction_cache.checked_at<=? RETURNING key",
  )
    .bind(scanKey, JSON.stringify({ offset: 0 }), now.toISOString(), new Date(now - 60000).toISOString())
    .first();
  if (!claim) return { checked: 0, triggered: 0 };
  const offset = (prior?.data.offset || 0) % count;
  const watches = (
    await env.DB.prepare("SELECT * FROM auction_watches WHERE enabled=1 ORDER BY id LIMIT 20 OFFSET ?")
      .bind(offset)
      .all()
  ).results;
  const ids = [...new Set(watches.map((w) => w.item_id))],
    budget = { deadline: Date.now() + 30000 };
  const values = await prices(
      env,
      ids.map((id) => ({ id, name: "Item #" + id })),
      now,
      budget,
    ),
    quotes = new Map(values.map((q) => [q.id, q]));
  const writes = [];
  const insertions = [];
  let triggered = 0;
  for (const watch of watches) {
    const value = quotes.get(watch.item_id);
    if (
      !value ||
      value.lookup_failed ||
      value.stale ||
      value.copper === null ||
      !stamp(value.observed_at) ||
      (watch.last_observed_at && Date.parse(value.observed_at) <= Date.parse(watch.last_observed_at))
    )
      continue;
    const crossed = watchMatch(watch.operator, watch.last_price_copper, value.copper, watch.target_copper);
    const predicate =
      "id=? AND enabled=1 AND operator=? AND target_copper=? AND COALESCE(last_observed_at,'')=? AND COALESCE(last_price_copper,-1)=? AND updated_at=?";
    const guard = [
      watch.id,
      watch.operator,
      watch.target_copper,
      watch.last_observed_at || "",
      watch.last_price_copper ?? -1,
      watch.updated_at,
    ];
    if (crossed) {
      insertions.push(writes.length);
      writes.push(
        env.DB.prepare(
          "INSERT INTO auction_alert_outbox(id,watch_id,account_id,item_id,item_name,operator,target_copper,observed_copper,observed_at,state,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? FROM auction_watches WHERE " +
            predicate +
            " ON CONFLICT(id) DO NOTHING",
        ).bind(
          watch.id + ":" + value.observed_at,
          watch.id,
          watch.account_id,
          watch.item_id,
          value.name,
          watch.operator,
          watch.target_copper,
          value.copper,
          value.observed_at,
          "pending",
          now.toISOString(),
          now.toISOString(),
          ...guard,
        ),
      );
    }
    writes.push(
      env.DB.prepare(
        "UPDATE auction_watches SET last_price_copper=?,last_observed_at=?,triggered_at=?,updated_at=? WHERE " +
          predicate,
      ).bind(
        value.copper,
        value.observed_at,
        crossed ? now.toISOString() : watch.triggered_at,
        now.toISOString(),
        ...guard,
      ),
    );
  }
  if (writes.length) {
    const results = await env.DB.batch(writes);
    triggered = insertions.reduce((n, i) => n + (results[i].meta.changes === 1 ? 1 : 0), 0);
  }
  await put(env, scanKey, { offset: (offset + watches.length) % count }, now);
  return { checked: watches.length, triggered };
}
async function icon(env, id, now, budget) {
  const cacheKey = "icon:" + id;
  let row = await cached(env, cacheKey);
  if (!row || now.getTime() - Date.parse(row.checked_at) > (row.failed === 1 ? 60000 : 7 * 86400000)) {
    const response = await upstream(env, "/v1/items/" + id + "/icon", budget, true),
      type = (response.headers.get("Content-Type") || "").split(";")[0];
    if (!["image/jpeg", "image/png", "image/webp"].includes(type)) fail(502, "Icona non disponibile.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 65536) fail(502, "Icona non disponibile.");
    const data = { type, body: btoa(String.fromCharCode(...bytes)) };
    await put(env, cacheKey, data, now);
    row = { data };
  }
  if (row.data.unavailable) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  return new Response(
    Uint8Array.from(atob(row.data.body), (c) => c.charCodeAt(0)),
    {
      headers: {
        "Content-Type": row.data.type,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
// A timestamp identifies an observation, not a price change. Keep unchanged prices.
function historyPoints(points) {
  const unique = new Map();
  for (const p of Array.isArray(points) ? points.slice(0, 2000) : []) {
    if (!stamp(p?.ts)) continue;
    const quantity = whole(p.quantity) ? p.quantity : null;
    const copper = quantity === 0 ? null : whole(p.min_unit) && p.min_unit > 0 ? p.min_unit : null;
    const ts = new Date(p.ts).toISOString();
    unique.set(ts, { observed_at: ts, copper, quantity });
  }
  return [...unique.values()].sort((a, b) => a.observed_at.localeCompare(b.observed_at)).slice(-30);
}
async function history(env, id, now, budget) {
  const cacheKey = "history:" + MARKET.house_key + ":" + id + ":min_unit";
  const old = await cached(env, cacheKey);
  let failed = !!old?.failed,
    source = old?.data.source || "local",
    resolution = old?.data.resolution || "observation";
  if (!fresh(old, now)) {
    let points = [];
    try {
      await verified(env, now, budget);
      const data = await upstream(env, `/v1/houses/${MARKET.house_key}/items/${id}/history?resolution=hour`, budget);
      if (!house(data.house) || data.item?.item_id !== id || data.resolution !== "hour" || !Array.isArray(data.points))
        throw Error("history_mismatch");
      points = historyPoints(data.points);
      source = "Forever AH";
      resolution = "hour";
      failed = false;
    } catch (_) {
      failed = true;
    }
    // Genuine current quotes can seed history during an outage, never read time.
    const current = await cached(env, key(id));
    if (stamp(current?.data.observed_at) && ["listed", "empty"].includes(current.data.kind)) {
      const p = current.data;
      points.push({ observed_at: p.observed_at, copper: p.copper, quantity: p.quantity });
    }
    const writes = points.map((p) =>
      env.DB.prepare(
        "INSERT INTO auction_history_points VALUES (?,?,?,?) ON CONFLICT(item_id,observed_at) DO NOTHING",
      ).bind(id, p.observed_at, p.copper, p.quantity),
    );
    writes.push(
      env.DB.prepare(
        "DELETE FROM auction_history_points WHERE item_id=? AND observed_at NOT IN (SELECT observed_at FROM auction_history_points WHERE item_id=? ORDER BY observed_at DESC LIMIT 30)",
      ).bind(id, id),
    );
    writes.push(
      env.DB.prepare(
        "INSERT INTO auction_cache VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=CASE WHEN excluded.checked_at>=auction_cache.checked_at THEN excluded.value ELSE auction_cache.value END,checked_at=MAX(auction_cache.checked_at,excluded.checked_at),failed=CASE WHEN excluded.checked_at>=auction_cache.checked_at THEN excluded.failed ELSE auction_cache.failed END",
      ).bind(cacheKey, JSON.stringify({ source, resolution }), now.toISOString(), failed ? 1 : 0),
    );
    await env.DB.batch(writes);
  }
  const points = (
    await env.DB.prepare(
      "SELECT observed_at,copper,quantity FROM auction_history_points WHERE item_id=? ORDER BY observed_at",
    )
      .bind(id)
      .all()
  ).results;
  return {
    item_id: id,
    market: MARKET.house_key,
    house_id: MARKET.house_id,
    metric: "min_unit",
    unit: "copper",
    resolution,
    source,
    points,
    stale: failed,
    from_cache: !!fresh(old, now),
  };
}
async function route(request, env, now = new Date(), ctx = null) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/auction/")) return null;
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) fail(403, "Apri Asta sul dominio personale MAGAZ.");
  const actor = await Accounts.authorize(request, env, now);
  await Accounts.refreshOwnership(env, actor, now);
  if (!(await Accounts.owned(env, actor, now)).length)
    fail(403, "Asta richiede un personaggio verificato del roster della gilda.");
  const budget = { deadline: Date.now() + 30000 };
  const historyMatch = url.pathname.match(/^\/auction\/history\/(\d+)$/);
  if (historyMatch && request.method === "GET") {
    const id = Number(historyMatch[1]);
    if (!validId(id)) fail(400, "ID oggetto non valido.");
    const stored = (
      await env.DB.prepare(
        "SELECT observed_at,copper,quantity FROM auction_history_points WHERE item_id=? ORDER BY observed_at",
      )
        .bind(id)
        .all()
    ).results;
    const old = await cached(env, "history:" + MARKET.house_key + ":" + id + ":min_unit");
    if (stored.length && url.searchParams.get("refresh") !== "1") {
      const stale = !fresh(old, now) || !!old?.failed;
      let refreshPending = false;
      if (stale && ctx?.waitUntil) {
        const leaseKey = "refresh:history:" + id;
        const claim = await env.DB.prepare(
          "INSERT INTO auction_cache VALUES (?,?,?,0) ON CONFLICT(key) DO UPDATE SET checked_at=excluded.checked_at WHERE auction_cache.checked_at<=? RETURNING key",
        )
          .bind(leaseKey, "{}", now.toISOString(), new Date(now - 35000).toISOString())
          .first();
        if (claim) {
          ctx.waitUntil(history(env, id, now, { deadline: Date.now() + 30000 }).catch(() => {}));
          refreshPending = true;
        }
      }
      return reply({
        item_id: id,
        market: MARKET.house_key,
        house_id: MARKET.house_id,
        metric: "min_unit",
        unit: "copper",
        source: old?.data.source || "local",
        resolution: old?.data.resolution || "observation",
        points: stored,
        stale,
        from_cache: true,
        refresh_pending: refreshPending,
      });
    }
    return reply(await history(env, id, now, budget));
  }
  if (url.pathname === "/auction/quotes" && request.method === "GET") {
    const ids = [...new Set((url.searchParams.get("ids") || "").split(",").map(Number))];
    if (!ids.length || ids.length > 20 || !ids.every(validId)) fail(400, "Elenco materiali non valido.");
    return reply({
      items: await prices(
        env,
        ids.map((id) => ({ id, name: "Item #" + id })),
        now,
        budget,
      ),
    });
  }
  const iconMatch = url.pathname.match(/^\/auction\/icon\/(\d+)$/);
  if (iconMatch && request.method === "GET") {
    const id = Number(iconMatch[1]);
    if (!validId(id)) fail(400, "ID oggetto non valido.");
    try {
      return await icon(env, id, now, budget);
    } catch (_) {
      await put(env, "icon:" + id, { unavailable: true }, now, true);
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
  }
  const favorites = async () =>
    (
      await env.DB.prepare("SELECT item_id FROM auction_favorites WHERE account_id=? ORDER BY created_at,item_id")
        .bind(actor.account_id)
        .all()
    ).results.map((r) => r.item_id);
  if (url.pathname === "/auction/watches" && request.method === "GET") {
    return reply({ watches: await watchItems(env, actor.account_id) });
  }
  if (url.pathname === "/auction/watches" && request.method === "POST") {
    let body;
    try {
      const raw = await request.text();
      if (raw.length > 2048) throw Error();
      body = JSON.parse(raw);
    } catch (_) {
      fail(400, "Richiesta non valida.");
    }
    if (
      !validId(body?.item_id) ||
      !whole(body?.target_copper) ||
      !["gte", "lte"].includes(body?.operator) ||
      typeof body.enabled !== "boolean"
    )
      fail(400, "Soglia o operatore non validi.");
    const itemData = await metadata(env, body.item_id, now, budget);
    if (body.enabled)
      await env.DB.prepare(
        "INSERT INTO auction_watches(id,account_id,item_id,target_copper,operator,created_at,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id,item_id) DO UPDATE SET target_copper=excluded.target_copper,operator=excluded.operator,enabled=1,triggered_at=NULL,updated_at=excluded.updated_at",
      )
        .bind(
          crypto.randomUUID(),
          actor.account_id,
          body.item_id,
          body.target_copper,
          body.operator,
          now.toISOString(),
          now.toISOString(),
        )
        .run();
    else
      await env.DB.prepare("UPDATE auction_watches SET enabled=0,updated_at=? WHERE account_id=? AND item_id=?")
        .bind(now.toISOString(), actor.account_id, body.item_id)
        .run();
    return reply({ watches: await watchItems(env, actor.account_id), item: itemData });
  }
  if (url.pathname === "/auction/favorites" && request.method === "POST") {
    let body;
    try {
      const raw = await request.text();
      if (raw.length > 1024) throw Error();
      body = JSON.parse(raw);
    } catch (_) {
      fail(400, "Richiesta non valida.");
    }
    if (!validId(body?.item_id) || typeof body.saved !== "boolean") fail(400, "Scegli un oggetto valido.");
    if (body.saved) {
      await metadata(env, body.item_id, now, budget);
      await env.DB.prepare(
        "INSERT INTO auction_favorites SELECT ?,?,? WHERE (SELECT COUNT(*) FROM auction_favorites WHERE account_id=?)<30 ON CONFLICT(account_id,item_id) DO NOTHING",
      )
        .bind(actor.account_id, body.item_id, now.toISOString(), actor.account_id)
        .run();
      if (!(await favorites()).includes(body.item_id)) fail(409, "Puoi salvare fino a 30 preferiti.");
    } else
      await env.DB.prepare("DELETE FROM auction_favorites WHERE account_id=? AND item_id=?")
        .bind(actor.account_id, body.item_id)
        .run();
    return reply({ favorite_ids: await favorites() });
  }
  if (request.method !== "GET") fail(405, "Metodo non supportato.");
  const ids = await favorites();
  let items = [],
    unavailable = false;
  if (url.pathname === "/auction/search") {
    const q = (url.searchParams.get("q") || "").trim();
    if ((q.length < 2 && !/^\d+$/.test(q)) || q.length > 60)
      fail(400, "Inserisci almeno due caratteri o un ID oggetto.");
    const found = await search(env, q, now, budget);
    items = found.items;
    unavailable = found.unavailable;
  } else if (url.pathname === "/auction/favorites") {
    const rows = ids.length
      ? (
          await env.DB.prepare("SELECT value FROM auction_cache WHERE key IN (" + ids.map(() => "?").join(",") + ")")
            .bind(...ids.map((id) => "item:" + id))
            .all()
        ).results
      : [];
    const names = new Map(
      rows.map((r) => {
        const m = JSON.parse(r.value);
        return [m.id, m];
      }),
    );
    items = ids.map((id) => names.get(id) || { id, name: "Item #" + id });
  } else fail(404, "Operazione asta non trovata.");
  return reply({
    market: { provider: MARKET.provider, label: MARKET.label, house_id: MARKET.house_id, house_key: MARKET.house_key },
    favorite_ids: ids,
    items: await prices(env, items, now, budget),
    search_unavailable: unavailable,
  });
}
async function cleanup(env, now) {
  await env.DB.prepare(
    "DELETE FROM auction_history_points WHERE NOT EXISTS(SELECT 1 FROM auction_cache c WHERE c.key='history:18:'||auction_history_points.item_id||':min_unit' AND c.checked_at>=?)",
  )
    .bind(new Date(now.getTime() - 30 * 86400000).toISOString())
    .run();
  await env.DB.prepare(
    "DELETE FROM auction_cache WHERE checked_at<? AND key NOT IN (SELECT 'item:'||item_id FROM auction_favorites)",
  )
    .bind(new Date(now.getTime() - 30 * 86400000).toISOString())
    .run();
}
export default { route, cleanup, quote, house, historyPoints, history, checkWatches };
