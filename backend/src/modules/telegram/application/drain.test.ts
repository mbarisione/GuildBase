import assert from "node:assert/strict";
import { test } from "node:test";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import { createFetchClients, type HttpClient } from "../../../shared/application/http-client.ts";
import { parseConfig } from "../../../shared/config.ts";
import { createTestDatabase } from "../../../testing/test-database.ts";
import { createTelegramModule } from "../module.ts";

const START = Date.parse("2026-12-01T10:00:00Z");
const TOKEN = "123456:" + "x".repeat(30);
const CHAT = "-100123456";
const PROPOSAL = "a".repeat(32);
const STARTS_AT = "2026-12-22T20:00:00.000Z";

const ENABLED = {
  TELEGRAM_ENABLED: "true",
  TELEGRAM_BOT_TOKEN: TOKEN,
  TELEGRAM_CHAT_ID: CHAT,
  TELEGRAM_CHAT_TYPE: "supergroup",
  TEST_ROSTER: { members: [{ id: "1", name: "Muriz Zone" }] },
  TEST_CATALOG: { dungeons: [{ id: "a", name: "Hall of Thanes" }] },
};

interface Call {
  method: string;
  body: Record<string, unknown>;
}

type Override = (
  method: string,
  body: Record<string, unknown>,
) => Response | null | undefined | Promise<Response | null | undefined>;

function setup(bindings: Record<string, unknown> = ENABLED, game?: HttpClient) {
  let clock = START;
  const db = createTestDatabase({ clock: () => clock });
  const calls: Call[] = [];
  const state: { override: Override | null; messageId: number } = { override: null, messageId: 1 };
  const telegram: HttpClient = async (url, init) => {
    const method = url.split("/").pop() as string;
    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    calls.push({ method, body });
    const forced = await state.override?.(method, body);
    if (forced) return forced;
    const result =
      method === "getMe"
        ? { id: 123456, is_bot: true }
        : method === "getChat"
          ? { id: Number(CHAT), type: bindings.TELEGRAM_CHAT_TYPE, permissions: { can_send_messages: true } }
          : method === "getChatMember"
            ? { status: "member", user: { id: 123456, is_bot: true } }
            : { message_id: (body.message_id as number | undefined) ?? state.messageId++, chat: { id: Number(CHAT) } };
    return Response.json({ ok: true, result });
  };
  const core: CoreDeps = {
    config: parseConfig(bindings),
    db,
    assets: undefined,
    http: createFetchClients({ telegram, ...(game ? { game } : {}) }),
    jwks: undefined,
    background: undefined,
  };
  const api = createTelegramModule(core).api;
  const row = async (sql: string) => db.prepare(sql).first<Record<string, unknown>>();
  const outbox = () => row("SELECT * FROM telegram_outbox ORDER BY rowid DESC LIMIT 1");
  const control = () => row("SELECT * FROM telegram_control");
  const seed = async (columns: Record<string, string | number | null> = {}, id = PROPOSAL) => {
    await db
      .prepare("INSERT INTO proposal_instances VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(id, "slot-" + id.slice(0, 4), STARTS_AT, "a", "creator", 1, 0, 1, "now", "now")
      .run();
    const fields = { proposal_id: id, state: "pending", updated_at: "now", ...columns };
    await db
      .prepare(
        `INSERT INTO telegram_outbox(${Object.keys(fields).join(",")}) VALUES (${Object.keys(fields)
          .map(() => "?")
          .join(",")})`,
      )
      .bind(...Object.values(fields))
      .run();
  };
  const methods = () => calls.map((call) => call.method);
  const now = () => new Date(clock);
  return {
    api,
    db,
    calls,
    state,
    outbox,
    control,
    seed,
    methods,
    now,
    advance: (ms: number) => (clock += ms),
    clock: () => clock,
  };
}

test("only the exact string true enables Telegram, and only with a complete destination", async () => {
  const cases: [Record<string, unknown>, boolean][] = [
    [ENABLED, true],
    [{ ...ENABLED, TELEGRAM_CHAT_TYPE: "group" }, true],
    [{ ...ENABLED, TELEGRAM_CHAT_TYPE: "channel" }, true],
    [{ ...ENABLED, TELEGRAM_ENABLED: "TRUE" }, false],
    [{ ...ENABLED, TELEGRAM_ENABLED: "1" }, false],
    [{ ...ENABLED, TELEGRAM_ENABLED: " true" }, false],
    [{ ...ENABLED, TELEGRAM_ENABLED: "false" }, false],
    [{ ...ENABLED, TELEGRAM_ENABLED: undefined }, false],
    [{ ...ENABLED, TELEGRAM_ENABLED: true }, false],
    [{ ...ENABLED, TELEGRAM_BOT_TOKEN: "123456:short" }, false],
    [{ ...ENABLED, TELEGRAM_BOT_TOKEN: undefined }, false],
    [{ ...ENABLED, TELEGRAM_CHAT_ID: "100123456" }, false],
    [{ ...ENABLED, TELEGRAM_CHAT_ID: "-12ab" }, false],
    [{ ...ENABLED, TELEGRAM_CHAT_TYPE: "private" }, false],
    [{ ...ENABLED, TELEGRAM_CHAT_TYPE: undefined }, false],
  ];
  for (const [bindings, expected] of cases) {
    const t = setup(bindings);
    try {
      assert.equal(t.api.configured(), expected, JSON.stringify(bindings));
    } finally {
      t.db.close();
    }
  }
});

test("a disabled drain answers disabled without touching the database or Telegram", async () => {
  const t = setup({ ...ENABLED, TELEGRAM_ENABLED: "false" });
  try {
    await t.seed();
    const prepared: string[] = [];
    const prepare = t.db.prepare.bind(t.db);
    t.db.prepare = (sql) => {
      prepared.push(sql);
      return prepare(sql);
    };
    assert.deepEqual(await t.api.drain(t.now()), { state: "disabled" });
    assert.deepEqual(prepared, []);
    assert.deepEqual(t.calls, []);
    assert.equal((await t.outbox())?.state, "pending");
  } finally {
    t.db.close();
  }
});

test("enqueue records pending only when configured and disabled otherwise", () => {
  for (const [bindings, expected] of [
    [ENABLED, "pending"],
    [{ ...ENABLED, TELEGRAM_ENABLED: "false" }, "disabled"],
  ] as const) {
    const t = setup(bindings);
    try {
      const recorded: { sql: string; values: unknown[] }[] = [];
      const sink = { mutate: (sql: string, values: unknown[] = []) => recorded.push({ sql, values }) };
      t.api.enqueue(sink as never, { id: "u" }, { slot: "s" }, "/reserve", new Date(START));
      t.api.enqueueWithdrawal(sink as never, { id: "u" }, { slot: "s" }, new Date(START));
      assert.equal(recorded.length, 5);
      assert.equal(recorded[2]?.values[0], expected);
      assert.equal(recorded[4]?.values[1], expected);
      const before = recorded.length;
      t.api.enqueue(sink as never, { id: "u" }, { slot: "s" }, "/completion", new Date(START));
      assert.equal(recorded.length, before);
    } finally {
      t.db.close();
    }
  }
});

test("idle ticks issue one read, no lease writes and no upstream calls", async () => {
  const t = setup();
  try {
    const prepared: string[] = [];
    const prepare = t.db.prepare.bind(t.db);
    t.db.prepare = (sql) => {
      prepared.push(sql);
      return prepare(sql);
    };
    assert.deepEqual(await t.api.drain(t.now()), { state: "idle" });
    assert.equal(prepared.length, 1);
    assert.ok(prepared[0]?.startsWith("SELECT "));
    assert.deepEqual(t.calls, []);
  } finally {
    t.db.close();
  }
});

test("rows queued as disabled are never delivered even after Telegram is enabled", async () => {
  const t = setup();
  try {
    await t.seed({ state: "disabled" });
    assert.deepEqual(await t.api.drain(t.now()), { state: "idle" });
    assert.deepEqual(t.calls, []);
    assert.equal((await t.outbox())?.state, "disabled");
  } finally {
    t.db.close();
  }
});

test("a pending announcement is validated, sent once and bound to the message", async () => {
  const t = setup();
  try {
    await t.seed();
    assert.deepEqual(await t.api.drain(t.now()), { state: "delivered" });
    assert.deepEqual(t.methods(), ["getMe", "getChat", "getChatMember", "sendMessage"]);
    const sent = t.calls[3]?.body;
    assert.equal(sent?.chat_id, CHAT);
    assert.equal(sent?.disable_notification, false);
    assert.equal(sent?.allow_paid_broadcast, false);
    assert.match(
      sent?.text as string,
      /Hall of Thanes · 22 dicembre 2026, ore 21:00\nNessun posto prenotato\.\n5 posti liberi/,
    );
    const row = await t.outbox();
    assert.equal(row?.state, "synced");
    assert.equal(row?.message_id, 1);
    assert.equal(row?.chat_id, CHAT);
    assert.equal(row?.bot_id, 123456);
    assert.equal(row?.attempts, 0);
    const lease = await t.control();
    assert.equal(lease?.lease_until, 0);
    assert.equal(lease?.lease_token, null);
    assert.equal(lease?.next_at, t.clock() + 3200);
    t.advance(10_000);
    assert.deepEqual(await t.api.drain(t.now()), { state: "idle" });
    assert.equal(t.calls.length, 4);
  } finally {
    t.db.close();
  }
});

test("a held lease keeps every other drain busy until it expires", async () => {
  const t = setup();
  try {
    await t.seed();
    await t.db
      .prepare("UPDATE telegram_control SET lease_token='holder',lease_until=?")
      .bind(t.clock() + 120_000)
      .run();
    assert.deepEqual(await t.api.drain(t.now()), { state: "busy" });
    assert.deepEqual(t.calls, []);
    assert.equal((await t.control())?.lease_token, "holder");
    t.advance(120_001);
    assert.deepEqual(await t.api.drain(t.now()), { state: "delivered" });
    assert.equal((await t.control())?.lease_token, null);
  } finally {
    t.db.close();
  }
});

test("pacing and pause keep the lease untouched", async () => {
  for (const [name, sql] of [
    ["pacing", "UPDATE telegram_control SET next_at=?"],
    ["paused", "UPDATE telegram_control SET paused=1"],
  ] as const) {
    const t = setup();
    try {
      await t.seed();
      await t.db
        .prepare(sql)
        .bind(...(name === "pacing" ? [t.clock() + 60_000] : []))
        .run();
      const before = await t.control();
      const state = (await t.api.drain(t.now())).state;
      assert.equal(state, "busy", name);
      assert.deepEqual(await t.control(), before, name);
      assert.deepEqual(t.calls, [], name);
    } finally {
      t.db.close();
    }
  }
});

test("a replaced lease stops the old holder from overwriting anything", async () => {
  const t = setup();
  try {
    await t.seed();
    t.state.override = async (method) => {
      if (method !== "sendMessage") return null;
      t.advance(120_001);
      await t.db
        .prepare(
          "UPDATE telegram_control SET lease_token='replacement',lease_until=?,next_at=?,config_hash='newer',bot_id=987",
        )
        .bind(t.clock() + 120_000, t.clock())
        .run();
      return null;
    };
    assert.deepEqual(await t.api.drain(t.now()), { state: "lease_lost" });
    const row = await t.outbox();
    assert.equal(row?.state, "sending");
    assert.equal(row?.message_id, null);
    const lease = await t.control();
    assert.equal(lease?.lease_token, "replacement");
    assert.equal(lease?.config_hash, "newer");
  } finally {
    t.db.close();
  }
});

test("an interrupted first send is ambiguous and never resent, while an interrupted edit resumes", async () => {
  const first = setup();
  const edit = setup();
  try {
    await first.seed({ state: "sending" });
    assert.deepEqual(await first.api.drain(first.now()), { state: "idle" });
    assert.equal((await first.outbox())?.state, "ambiguous");
    assert.equal((await first.outbox())?.last_error, "interrupted_delivery");
    assert.ok(!first.methods().includes("sendMessage"));

    await edit.seed({
      state: "sending",
      message_id: 7,
      chat_id: CHAT,
      bot_id: 123456,
      delivered_version: 1,
      version: 2,
    });
    assert.deepEqual(await edit.api.drain(edit.now()), { state: "delivered" });
    assert.deepEqual(edit.methods().slice(-1), ["editMessageText"]);
    assert.equal(edit.calls.at(-1)?.body.message_id, 7);
    assert.equal((await edit.outbox())?.state, "synced");
  } finally {
    first.db.close();
    edit.db.close();
  }
});

const EDITABLE = { message_id: 7, chat_id: CHAT, bot_id: 123456, delivered_version: 1, version: 2 };
const fail =
  (status: number, body: Record<string, unknown> = {}) =>
  () =>
    Response.json({ ok: false, error_code: status, ...body }, { status });

test("transient edit failures back off exponentially, spend attempts and block at eight", async () => {
  const t = setup();
  try {
    await t.seed(EDITABLE);
    t.state.override = (method) => (method === "editMessageText" ? fail(503)() : null);
    const delays: number[] = [];
    for (let attempt = 1; attempt <= 7; attempt++) {
      assert.deepEqual(await t.api.drain(t.now()), { state: "pending" });
      const row = await t.outbox();
      assert.equal(row?.attempts, attempt);
      delays.push(((row?.next_at as number) - t.clock()) / 1000);
      assert.equal(JSON.parse(row?.last_error as string).reason, "response_ambiguous");
      t.advance((row?.next_at as number) - t.clock() + 1);
      t.advance(3200);
    }
    assert.deepEqual(delays, [30, 60, 120, 240, 480, 960, 1920]);
    await t.db.prepare("UPDATE telegram_control SET next_at=0").run();
    assert.deepEqual(await t.api.drain(t.now()), { state: "blocked" });
    assert.equal((await t.outbox())?.attempts, 8);
  } finally {
    t.db.close();
  }
});

test("rate limiting honours retry_after, refunds the attempt and delays the whole queue", async () => {
  const t = setup();
  try {
    await t.seed({ ...EDITABLE, attempts: 7 });
    t.state.override = (method) =>
      method === "editMessageText" ? fail(429, { parameters: { retry_after: 120 } })() : null;
    assert.deepEqual(await t.api.drain(t.now()), { state: "pending" });
    const row = await t.outbox();
    assert.equal(row?.attempts, 7);
    assert.equal(row?.next_at, t.clock() + 120_000);
    assert.equal((await t.control())?.next_at, t.clock() + 120_000);
    const calls = t.calls.length;
    t.advance(5000);
    assert.deepEqual(await t.api.drain(t.now()), { state: "idle" });
    assert.equal(t.calls.length, calls);
  } finally {
    t.db.close();
  }
});

test("permission failures block the announcement and pause the queue", async () => {
  const t = setup();
  try {
    await t.seed(EDITABLE);
    t.state.override = (method) => (method === "editMessageText" ? fail(403)() : null);
    assert.deepEqual(await t.api.drain(t.now()), { state: "blocked" });
    assert.equal((await t.outbox())?.state, "blocked");
    assert.equal((await t.control())?.paused, 1);
    const calls = t.calls.length;
    t.advance(500_000);
    assert.deepEqual(await t.api.drain(t.now()), { state: "idle" });
    assert.equal(t.calls.length, calls);
  } finally {
    t.db.close();
  }
});

test("an unconfirmed first send is ambiguous, but an explicit rejection is not", async () => {
  const lost = setup();
  const rejected = setup();
  try {
    await lost.seed();
    lost.state.override = (method) => {
      if (method === "sendMessage") throw new Error("socket closed");
      return null;
    };
    assert.deepEqual(await lost.api.drain(lost.now()), { state: "ambiguous" });
    assert.equal(JSON.parse((await lost.outbox())?.last_error as string).reason, "transport_ambiguous");

    await rejected.seed();
    rejected.state.override = (method) =>
      method === "sendMessage" ? fail(400, { description: "bad request" })() : null;
    assert.deepEqual(await rejected.api.drain(rejected.now()), { state: "blocked" });
  } finally {
    lost.db.close();
    rejected.db.close();
  }
});

test("an edit that changes nothing counts as delivered", async () => {
  const t = setup();
  try {
    await t.seed(EDITABLE);
    t.state.override = (method) =>
      method === "editMessageText" ? fail(400, { description: "Bad Request: message is not modified" })() : null;
    assert.deepEqual(await t.api.drain(t.now()), { state: "delivered" });
    const row = await t.outbox();
    assert.equal(row?.state, "synced");
    assert.equal(row?.message_id, 7);
  } finally {
    t.db.close();
  }
});

test("a message already bound to another announcement is a binding conflict", async () => {
  const t = setup();
  try {
    await t.seed(
      { state: "synced", message_id: 1, chat_id: CHAT, bot_id: 123456, delivered_version: 1 },
      "b".repeat(32),
    );
    await t.seed();
    assert.deepEqual(await t.api.drain(t.now()), { state: "ambiguous" });
    const row = await t.outbox();
    assert.equal(row?.message_id, null);
    assert.equal(JSON.parse(row?.last_error as string).reason, "message_binding_conflict");
  } finally {
    t.db.close();
  }
});

test("source outages gate the queue without spending delivery attempts", async () => {
  const t = setup({ ...ENABLED, TEST_ROSTER: undefined }, async () => new Response("{}", { status: 503 }));
  try {
    await t.seed(EDITABLE);
    assert.deepEqual(await t.api.drain(t.now()), { state: "pending" });
    const row = await t.outbox();
    assert.equal(row?.attempts, 0);
    assert.equal(row?.next_at, t.clock() + 30_000);
    assert.equal(JSON.parse(row?.last_error as string).dataset, "roster");
    assert.equal((await t.control())?.next_at, t.clock() + 30_000);
    assert.ok(!t.methods().includes("editMessageText"));
  } finally {
    t.db.close();
  }
});

test("an announcement for a past proposal is suppressed, not sent", async () => {
  const past = setup();
  try {
    await past.seed();
    past.advance(40 * 86_400_000);
    assert.deepEqual(await past.api.drain(past.now()), { state: "suppressed" });
    assert.equal((await past.outbox())?.state, "suppressed");
    assert.ok(!past.methods().includes("sendMessage"));
  } finally {
    past.db.close();
  }
});

test("a drain without a database rejects instead of answering", async () => {
  const core: CoreDeps = {
    config: parseConfig(ENABLED),
    db: undefined,
    assets: undefined,
    http: createFetchClients(),
    jwks: undefined,
    background: undefined,
  };
  const api = createTelegramModule(core).api;
  const unavailable = { name: "TypeError", message: "The DB binding is not configured" };
  await assert.rejects(() => api.drain(new Date(START)), unavailable);
  await assert.rejects(() => api.cleanup(new Date(START)), unavailable);
  assert.equal(api.configured(), true);
});

test("cleanup removes proposals only after thirty days past departure", async () => {
  const t = setup();
  try {
    await t.seed();
    const startsAt = Date.parse(STARTS_AT);
    await t.api.cleanup(new Date(startsAt + 30 * 86_400_000 - 1));
    assert.ok(await t.outbox());
    await t.api.cleanup(new Date(startsAt + 30 * 86_400_000 + 1));
    assert.equal(await t.outbox(), null);
  } finally {
    t.db.close();
  }
});

const pauseForValidation = (t: ReturnType<typeof setup>) =>
  t.db.prepare("UPDATE telegram_control SET paused=2,config_hash='stale-validation'").run();

test("a resume with an empty queue validates the destination, unpauses and sends nothing", async () => {
  const t = setup();
  try {
    await pauseForValidation(t);
    assert.deepEqual(await t.api.drain(t.now()), { state: "queue_resumed" });
    assert.deepEqual(t.methods(), ["getMe", "getChat", "getChatMember"]);
    const lease = await t.control();
    assert.equal(lease?.paused, 0);
    assert.equal(lease?.bot_id, 123456);
    assert.notEqual(lease?.config_hash, "stale-validation");
    assert.equal(lease?.lease_token, null);
  } finally {
    t.db.close();
  }
});

test("a resume with queued work validates once and then delivers it", async () => {
  const t = setup();
  try {
    await t.seed();
    await pauseForValidation(t);
    assert.deepEqual(await t.api.drain(t.now()), { state: "delivered" });
    assert.deepEqual(t.methods(), ["getMe", "getChat", "getChatMember", "sendMessage"]);
    assert.equal((await t.control())?.paused, 0);
  } finally {
    t.db.close();
  }
});

test("a transient validation failure keeps the resume pending and retries after five minutes", async () => {
  const t = setup();
  try {
    await pauseForValidation(t);
    t.state.override = (method) => (method === "getMe" ? new Response("{}", { status: 503 }) : null);
    assert.deepEqual(await t.api.drain(t.now()), { state: "preflight_retry" });
    const lease = await t.control();
    assert.equal(lease?.paused, 2);
    assert.equal(lease?.next_at, t.clock() + 300_000);
    const calls = t.calls.length;
    t.advance(30_000);
    assert.deepEqual(await t.api.drain(t.now()), { state: "busy" });
    assert.equal(t.calls.length, calls);
    t.advance(300_000);
    t.state.override = null;
    assert.deepEqual(await t.api.drain(t.now()), { state: "queue_resumed" });
    assert.equal((await t.control())?.paused, 0);
  } finally {
    t.db.close();
  }
});

test("a rate-limited validation waits for retry_after, defaulting to a minute", async () => {
  for (const [retry, seconds] of [
    [600, 600],
    [0, 60],
    ["invalid", 60],
  ] as const) {
    const t = setup();
    try {
      await pauseForValidation(t);
      t.state.override = (method) => (method === "getMe" ? fail(429, { parameters: { retry_after: retry } })() : null);
      assert.deepEqual(await t.api.drain(t.now()), { state: "preflight_retry" });
      const lease = await t.control();
      assert.equal(lease?.paused, 2);
      assert.equal(lease?.next_at, t.clock() + seconds * 1000);
    } finally {
      t.db.close();
    }
  }
});

test("a denied or mismatched destination during resume pauses the queue for good", async () => {
  for (const [name, override] of [
    ["denied", (method: string) => (method === "getChatMember" ? fail(403)() : null)],
    [
      "wrong chat",
      (method: string) =>
        method === "getChat" ? Response.json({ ok: true, result: { id: -999, type: "supergroup" } }) : null,
    ],
    [
      "wrong type",
      (method: string) =>
        method === "getChat" ? Response.json({ ok: true, result: { id: Number(CHAT), type: "channel" } }) : null,
    ],
  ] as const) {
    const t = setup();
    try {
      await pauseForValidation(t);
      t.state.override = override;
      assert.deepEqual(await t.api.drain(t.now()), { state: "blocked" }, name);
      assert.equal((await t.control())?.paused, 1, name);
      const calls = t.calls.length;
      t.advance(500_000);
      assert.deepEqual(await t.api.drain(t.now()), { state: "idle" }, name);
      assert.equal(t.calls.length, calls, name);
    } finally {
      t.db.close();
    }
  }
});

test("a lease lost while storing the validated configuration leaves the queue in resume", async () => {
  const t = setup();
  try {
    await pauseForValidation(t);
    t.state.override = async (method) => {
      if (method === "getChatMember") t.advance(120_001);
      return null;
    };
    assert.deepEqual(await t.api.drain(t.now()), { state: "lease_lost" });
    assert.equal((await t.control())?.paused, 2);
  } finally {
    t.db.close();
  }
});
