import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import Accounts from "../../../account.mjs";
import { MARKET } from "../../../auction-config.mjs";
import Auction from "../../../auction.mjs";
import * as calendar from "../../../calendar.mjs";
import { localDB } from "../../../local-db.mjs";
import Telegram from "../../../telegram.mjs";
import type { TelegramParticipant, TelegramProposal } from "../../modules/telegram/application/public.ts";
import {
  encodeValue,
  type AccountsOracle,
  type AuctionOracle,
  type BookingOracle,
  type CalendarOracle,
  type CollectionOracle,
  type DeterministicSeal,
  type MalformedKey,
  type MigrationsOracle,
  type OldSource,
  type SealerRejection,
  type SqlOracle,
  type StringsOracle,
  type TelegramOracle,
  dayDates,
  slotLabels,
} from "./oracles.ts";
import { sqlInventory } from "./sql-inventory.ts";

const check = process.argv.includes("--check");
const SOURCES: readonly OldSource[] = ["worker", "account", "auction", "collection", "telegram"];
const text = (name: string): string => fs.readFileSync(new URL(`../../../${name}`, import.meta.url), "utf8");
const source = Object.fromEntries(SOURCES.map((name) => [name, text(`${name}.mjs`)])) as Record<OldSource, string>;

const GENERATED_BY = "backend/src/testing/golden/record-oracles.ts";
const OUTPUT = new URL("./oracles/", import.meta.url);
const VECTORS = new URL("../../modules/accounts/infrastructure/token-sealer.vectors.json", import.meta.url);

function render(value: unknown, expand: number, depth = 0): string {
  const pad = "  ".repeat(depth + 1);
  const close = "  ".repeat(depth);
  if (depth > expand || value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    const flat = JSON.stringify(value);
    if (value.length === 0 || (depth > 0 && flat.length <= 100 && value.every((item) => typeof item !== "object")))
      return flat;
    return `[\n${value.map((item) => pad + render(item, expand, depth + 1)).join(",\n")}\n${close}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return "{}";
  return `{\n${entries.map(([key, item]) => `${pad}${JSON.stringify(key)}: ${render(item, expand, depth + 1)}`).join(",\n")}\n${close}}`;
}

const files = new Map<string, string>();
function emit(location: URL, value: unknown, expand = 1): void {
  assert.deepEqual(JSON.parse(JSON.stringify(value)), value, `${location.pathname} does not survive JSON`);
  files.set(fileURLToPath(location), render(value, expand) + "\n");
}

function withClock<T>(now: number, run: () => T): T {
  const original = Date.now;
  Date.now = () => now;
  try {
    return run();
  } finally {
    Date.now = original;
  }
}

function literals(code: string): string[] {
  const file = ts.createSourceFile("old.mjs", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    )
      found.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...found].filter((literal) => literal.length >= 3 && /[A-Za-zÀ-ÿ]/.test(literal));
}

const SQL_START = /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|WITH|PRAGMA|BEGIN|DROP|ALTER)\b/i;

function strings(): void {
  const output: StringsOracle = {
    files: Object.fromEntries(
      SOURCES.map((name) => [name, literals(source[name]).filter((literal) => !SQL_START.test(literal))]),
    ) as StringsOracle["files"],
  };
  emit(new URL("strings.json", OUTPUT), { generatedBy: GENERATED_BY, ...output }, 2);
}

function sqlStatements(): void {
  const unique = (statements: string[]) => [...new Set(statements)];
  const files: SqlOracle["files"] = {
    telegram: unique(sqlInventory(source.telegram, "js")),
    collection: unique(sqlInventory(source.collection, "js")),
    worker: unique(sqlInventory(source.worker, "js")),
    localDb: unique(sqlInventory(text("local-db.mjs"), "js")),
  };
  const MARKER = /^SELECT 1 FROM sqlite_master WHERE name='([a-z_]+)'$/;
  const localDbMarkers = files.localDb.flatMap((sql) => MARKER.exec(sql)?.[1] ?? []);
  assert.ok(files.telegram.length >= 20 && files.collection.length >= 15 && files.worker.length >= 40);
  assert.equal(localDbMarkers.length, 12);
  emit(new URL("sql.json", OUTPUT), { generatedBy: GENERATED_BY, files, localDbMarkers }, 2);
}

const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

function quoted(code: string, quote: string, start: RegExp): string[] {
  const pattern = new RegExp(`${quote}((?:[^${quote}\\\\]|\\\\.)*)${quote}`, "g");
  return [...code.matchAll(pattern)].map((match) => match[1] as string).filter((value) => start.test(value));
}

function accounts(): void {
  const old = source.account;
  const messages = [
    ...quoted(old, '"', /^[A-ZÈ][^"]*\s[^"]*[.;]$/),
    ...quoted(old, "`", /^Identità verificata; il profilo/),
  ].filter((message) => !message.includes("/") && !message.includes("="));
  const sql = [
    ...quoted(old, '"', /^(SELECT|INSERT|UPDATE|DELETE)\b/),
    ...quoted(old, "`", /^(SELECT|INSERT|UPDATE|DELETE)\b/),
  ].map(normalize);
  const output: AccountsOracle = { messages: [...new Set(messages)], sql: [...new Set(sql)] };
  assert.ok(output.messages.length >= 40 && output.sql.length >= 35);
  emit(new URL("accounts.json", OUTPUT), { generatedBy: GENERATED_BY, ...output });
}

const BOUNDARY = "2026-12-05T20:00:00Z";

function auction(): void {
  const old = source.auction;
  const SQL = /(["`])((?:INSERT|SELECT|UPDATE|DELETE)[^"`]*)\1/g;
  const raised = [...old.matchAll(/fail\(\d+, "([^"]+)"\)/g)].map((match) => match[1] as string);
  const sql = [...old.matchAll(SQL)].map((match) => match[2] as string);
  const nowMs = Date.parse(BOUNDARY);
  const hour = (n: number) => new Date(Date.parse("2026-12-01T00:00:00Z") + n * 3_600_000).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const row = (current: Record<string, unknown>, item: unknown = { item_id: 5, name: "Light Feather" }) => ({
    item,
    current,
  });
  const HOUSE = { house_key: 18, house_id: 110, region: "eu", house_type: "real", name: "Alliance Auction House" };

  const houseInputs: unknown[] = [
    ...[
      { item_id: 7, name: "x" },
      { item_id: 7, name: "x", has_icon: true },
      { item_id: -7, name: "x" },
      { item_id: 7.5, name: "x" },
      { item_id: 7 },
      { name: "x" },
      "text",
      42,
      [],
      {},
      HOUSE,
      { ...HOUSE, house_key: 1 },
    ],
    ...[null, undefined, 0, "", false, NaN, "text", 18, [], { ...HOUSE, house_key: 33 }, { ...HOUSE, region: "us" }],
    ...[
      { ...HOUSE, house_id: 0 },
      { ...HOUSE, house_type: "unified" },
      { ...HOUSE, name: "Horde Auction House" },
    ],
  ];
  const historyInputs: unknown[] = [
    [
      { ts: hour(3), min_unit: 10, quantity: 2 },
      { ts: hour(1), min_unit: 0, quantity: 2 },
      { ts: hour(3), min_unit: 11, quantity: 0 },
    ],
    [{ ts: "2026-01-01T00:00:00Z", min_unit: 100, quantity: 0 }],
    [{ ts: "2026-01-01T00:00:00Z", quantity: 1 }],
    [{ ts: "garbage" }, null, { ts: hour(2), min_unit: 2 ** 53, quantity: 4 }],
    Array.from({ length: 70 }, (_, n) => ({ ts: hour(n), min_unit: n, quantity: n % 3 })),
    Array.from({ length: 45 }, (_, n) => ({ ts: hour(44 - n), min_unit: 100 + n, quantity: n })),
    [{ ts: "2026-12-05T20:06:00Z", quantity: 1 }],
    [{ ts: "2026-12-05T20:05:00Z", quantity: 1 }],
    [{ ts: "2026-12-01T00:00:00+01:00", quantity: 1 }],
    [{ ts: hour(1), min_unit: 1.5, quantity: -2 }],
    null,
    "x",
    {},
  ];
  const quoteInputs: unknown[] = [
    row({ ts: nowIso, min_unit: 100, quantity: null }),
    row({ ts: nowIso, min_unit: 100, quantity: 0 }),
    row({ ts: nowIso, min_unit: 1.5, quantity: 3 }),
    row({ ts: nowIso, quantity: 3 }),
    row({ ts: "2000-01-01T00:00:00+02:00", min_unit: 9, quantity: 1 }),
    row({ ts: "never" }),
    row({ ts: nowIso, min_unit: 9, quantity: 1 }, { item_id: 5, name: "" }),
    row({ ts: nowIso, min_unit: 9, quantity: 1 }, { item_id: 5, name: "x", has_icon: true }),
    row({ ts: "2026-12-05T20:05:00Z", min_unit: 9, quantity: 1 }),
    row({ ts: "2026-12-05T20:05:01Z", min_unit: 9, quantity: 1 }),
    row({ ts: nowIso, min_unit: 282, quantity: 3420 }),
    row({ ts: nowIso, min_unit: 10, quantity: -1 }),
    null,
    {},
  ];
  const output: AuctionOracle = {
    raisedMessages: [...new Set(raised)],
    sql: [...new Set(sql)],
    market: { ...MARKET },
    nowMs,
    houses: houseInputs.map((input) => ({ input: encodeValue(input), result: encodeValue(Auction.house(input)) })),
    history: historyInputs.map((input) => ({
      input: encodeValue(input),
      output: withClock(nowMs, () => Auction.historyPoints(input)),
    })),
    quotes: quoteInputs.map((input) => ({
      input: encodeValue(input),
      output: withClock(nowMs, () => Auction.quote(input)),
    })),
  };
  assert.ok(output.raisedMessages.length >= 5 && output.sql.length >= 20);
  assert.ok(output.quotes.some((entry) => entry.output !== null) && output.history.some((entry) => entry.output));
  emit(new URL("auction.json", OUTPUT), { generatedBy: GENERATED_BY, ...output });
}

function booking(): void {
  const found = [...source.worker.matchAll(/\bfail\(\s*\d+,\s*"((?:[^"\\]|\\.)*)"/g)].map(
    (match) => JSON.parse(`"${match[1]}"`) as string,
  );
  const output: BookingOracle = { failMessages: [...new Set(found)] };
  assert.ok(output.failMessages.length >= 30);
  emit(new URL("booking.json", OUTPUT), { generatedBy: GENERATED_BY, ...output });
}

const COLLECTION_MESSAGES = [
  "Aggiornamento non disponibile. Ultimi dati conservati.",
  "Aggiornamento Blizzard non ancora configurato.",
  "Avvio raccolta non configurato.",
  "Metodo non supportato.",
  "Operazione non disponibile.",
  "È richiesto un personaggio verificato del roster.",
  "Snapshot fuori limite.",
  "Snapshot mancanti.",
  "Snapshot inutilizzabile.",
  "Rilevazione non valida.",
  "Esito raccolta non valido.",
  "Raccolta superata da una nuova richiesta.",
  "Raccolta non più attiva.",
  "Pubblicazione non ancora verificata.",
  "Identificativo raccolta non valido.",
  "Esito della raccolta non disponibile. Riprova per verificare la raccolta attiva.",
  "Tempo massimo della raccolta superato. Ultimi dati conservati.",
  "GitHub temporaneamente al limite. Riprova più tardi.",
  "Raccolta o pubblicazione non riuscita. Ultimi dati conservati.",
  "Conferma della raccolta non riuscita. Ultimi dati conservati; riprova.",
];

function collection(): void {
  const old = source.collection.replaceAll("\\u00e0", "à");
  for (const message of COLLECTION_MESSAGES) assert.ok(old.includes(message), `old collection.mjs lacks: ${message}`);
  const scanned = [...old.matchAll(/(?:fail\(\d+,\s*|"|')([A-ZÈ][^"'`\n]*[.)]) ?["']?/g)].map(
    (match) => match[1] as string,
  );
  const italianLiterals = [
    ...new Set(
      scanned.filter(
        (value) => /\s/.test(value) && /\.$|\)\.$/.test(value) && !/^(?:SELECT|INSERT|UPDATE|DELETE)/.test(value),
      ),
    ),
  ];
  const concatenation = (pattern: RegExp) => {
    const match = old.match(pattern);
    assert.ok(match, String(pattern));
    return { prefix: match[1] as string, suffix: match[2] as string };
  };
  const output: CollectionOracle = {
    messages: COLLECTION_MESSAGES,
    italianLiterals,
    knownPrefixes: ["Avvio raccolta non riuscito (GitHub HTTP ", "Identità della raccolta non verificata ("],
    dispatchFailed: concatenation(/"(Avvio raccolta non riuscito \(GitHub HTTP )" \+ response\.status \+ "(\)\.)"/),
    identityUnverified: concatenation(/"(Identità della raccolta non verificata \()" \+ phase \+ "(\)\.)"/),
  };
  assert.ok(italianLiterals.length >= 20);
  emit(new URL("collection.json", OUTPUT), { generatedBy: GENERATED_BY, ...output });
}

const TELEGRAM_USER_FACING = [
  "Orario indicativo ",
  "Orario da concordare",
  "Proposta annullata.",
  "Partenza passata.",
  "Iscrizioni chiuse dal proponente.",
  "Nessun posto prenotato.",
  "Gruppo al completo · 0 posti liberi",
  "Personaggio",
  " Da riconfermare dopo il cambio di istanza.",
  "posto libero",
  "posti liberi",
  "Apri e prenotati",
  "Apri proposta",
  "Apri il gruppo",
  " si è prenotato come ",
  "Si \\u00e8 liberato un posto",
  ", ore ",
];

function telegram(): void {
  for (const value of TELEGRAM_USER_FACING) assert.ok(source.telegram.includes(value), value);
  const NOW = new Date("2026-12-01T10:00:00Z");
  const ID = "a".repeat(32);
  const roster = { members: ["1", "2", "3", "4", "5"].map((id) => ({ id, name: "Character " + id })) };
  const catalog = { dungeons: [{ id: "a", name: "Hall of Thanes" }] };
  const proposal = (overrides: Partial<TelegramProposal> = {}): TelegramProposal => ({
    id: ID,
    proposal_id: ID,
    slot: "slot",
    starts_at: "2026-12-22T20:00:00.000Z",
    dungeon_id: "a",
    creator_id: "u",
    revision: 2,
    cancelled: 0,
    is_current: 1,
    created_at: "x",
    updated_at: "x",
    departure_day: null,
    suggested_time: null,
    enrollment_closed: null,
    expires_at: null,
    participants: [],
    ...overrides,
  });
  const person = (id: string, role: TelegramParticipant["role"], confirmed_revision = 2): TelegramParticipant => ({
    participant_id: "p" + id,
    nickname: "n" + id,
    character_id: id,
    role,
    confirmed_revision,
  });
  const variants: [string, TelegramProposal, Date][] = [
    ["empty", proposal(), NOW],
    ["cancelled", proposal({ cancelled: 1 }), NOW],
    ["not current", proposal({ is_current: 0 }), NOW],
    ["expired", proposal(), new Date("2027-01-01T00:00:00Z")],
    ["day proposal", proposal({ departure_day: "2026-12-22", expires_at: "2026-12-22T23:00:00.000Z" }), NOW],
    [
      "day proposal with time and closed enrollment",
      proposal({
        departure_day: "2026-12-22",
        suggested_time: "21:30",
        enrollment_closed: 1,
        expires_at: "2026-12-22T23:00:00.000Z",
      }),
      NOW,
    ],
    [
      "sorted, stale and unknown characters",
      proposal({
        participants: [person("3", "dps"), person("9", "tank", 1), person("1", "healer"), person("2", "dps")],
      }),
      NOW,
    ],
    [
      "full group",
      proposal({
        participants: [
          person("1", "tank"),
          person("2", "healer"),
          person("3", "dps"),
          person("4", "dps"),
          person("5", "dps"),
        ],
      }),
      NOW,
    ],
    [
      "one seat left",
      proposal({ participants: [person("1", "tank"), person("2", "healer"), person("3", "dps"), person("4", "dps")] }),
      NOW,
    ],
    ["control characters", proposal({ dungeon_id: "x\u0001y\n" + "z".repeat(200) }), NOW],
  ];
  const BASE = "https://example.test/app/";
  const boundary = Date.parse("2026-12-22T21:00:00.000Z");
  const statusProposals: [string, TelegramProposal][] = [
    ["active", proposal()],
    ["cancelled", proposal({ cancelled: 1 })],
    ["not current", proposal({ is_current: 0 })],
    ["explicit expiry", proposal({ expires_at: "2026-12-22T23:00:00.000Z" })],
  ];
  const instants = [NOW.getTime(), boundary - 1, boundary, boundary + 1, Date.parse("2026-12-22T23:00:00.000Z")];
  const output: TelegramOracle = {
    userFacing: TELEGRAM_USER_FACING,
    roster,
    catalog,
    announcements: variants.map(([name, value, now]) => ({
      name,
      proposal: value,
      now: now.toISOString(),
      plain: Telegram.message(value, roster, catalog, undefined, now),
      linked: Telegram.message(value, roster, catalog, BASE, now),
    })),
    statuses: statusProposals.flatMap(([name, value]) =>
      instants.map((at) => ({
        name,
        proposal: value,
        at: new Date(at).toISOString(),
        status: Telegram.status(value, new Date(at)),
      })),
    ),
  };
  assert.deepEqual(new Set(output.statuses.map((entry) => entry.status)), new Set(["active", "cancelled", "expired"]));
  emit(new URL("telegram.json", OUTPUT), { generatedBy: GENERATED_BY, ...output });
}

const lastSunday = (year: number, month: number): number => {
  const last = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, last.getUTCDate() - last.getUTCDay(), 1);
};

const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 3_600_000;
const parts = (value: Date) => {
  const p = calendar.romeParts(value);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
};

function calendarOracle(): void {
  const transitions: number[] = [];
  for (let year = 2026; year <= 2036; year++) transitions.push(lastSunday(year, 2), lastSunday(year, 9));
  const offset = (ms: number) => Date.parse(parts(new Date(ms)) + "Z") - ms;
  for (const at of transitions) assert.notEqual(offset(at - 1000), offset(at), iso(at));

  const stamps = new Set<number>();
  const detailed = new Set<number>();
  for (const at of transitions) {
    for (let minutes = -120; minutes <= 120; minutes += 5) detailed.add(at + minutes * 60_000);
    for (let minutes = -5; minutes <= 5; minutes++) detailed.add(at + minutes * 60_000);
    for (let day = -1; day <= 1; day++)
      for (const hour of [19, 20, 21, 22, 23])
        for (const jitter of [-1, 0, 1]) stamps.add(at - 3_600_000 + day * 86_400_000 + hour * 3_600_000 + jitter);
  }
  for (let year = 2026; year <= 2036; year++)
    for (const month of [0, 3, 6, 9]) stamps.add(Date.UTC(year, month, 17, 20, 59, 59, 999));
  for (const ms of detailed) stamps.add(ms);

  // Year rollover: every 31 December / 1 January between 2026 and 2037. Hourly on the hour and 1 ms before it
  // for the three days around the new year (all 24 Rome hours of 31 December and 1 January, including the
  // 23:00-01:00 local slot and day-window edges), plus an off-the-hour sample for the wider week.
  for (let year = 2026; year <= 2036; year++) {
    const near = Date.UTC(year, 11, 30);
    for (let hour = 0; hour <= 72; hour++) {
      stamps.add(near + hour * HOUR);
      stamps.add(near + hour * HOUR - 1);
    }
    const week = Date.UTC(year, 11, 28);
    for (let hour = 0; hour < 7 * 24; hour++) stamps.add(week + hour * HOUR + 17 * 60_000 + 31_000);
  }
  // Stride sample across 2026-2028 (the old test's stride): coprime with 24 h, so every Rome hour of the day,
  // including 06:00-18:00 local, is hit repeatedly, with cutoff and expiry recorded for each.
  const STRIDE = 29 * HOUR + 11 * 60_000 + 7_000;
  for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2029, 0, 1); at += STRIDE) {
    stamps.add(at);
    detailed.add(at);
  }

  const slotStarts: Record<string, string> = {};
  const dayBounds: Record<string, [string, string]> = {};
  const samples = [...stamps]
    .sort((a, b) => a - b)
    .map((ms) => {
      const now = new Date(ms);
      const slots = calendar.agendaSlots(now);
      const days = calendar.agendaDays(now);
      for (const slot of slots) {
        assert.equal(slot.expires_at, calendar.departureExpiry(slot.starts_at));
        assert.ok((slotStarts[slot.slot] ??= slot.starts_at) === slot.starts_at, slot.slot);
      }
      for (const day of days) {
        const bounds = (dayBounds[day.date] ??= [day.starts_at, day.expires_at]);
        assert.deepEqual(bounds, [day.starts_at, day.expires_at], day.date);
      }
      const first = { slot: slots[0]?.slot as string, day: days[0]?.date as string };
      assert.deepEqual(
        slots.map((slot) => slot.slot),
        slotLabels(first.slot),
        iso(ms),
      );
      assert.deepEqual(
        days.map((day) => day.date),
        dayDates(first.day),
        iso(ms),
      );
      const row: CalendarOracle["samples"][number] = { at: iso(ms), rome: parts(now), ...first };
      if (!detailed.has(ms)) return row;
      return { ...row, cutoff: calendar.bookingCutoff(now), expiry: calendar.departureExpiry(iso(ms)) };
    });

  const romeStart: Record<string, string[]> = {};
  const dates = new Set<string>(["2026-12-05"]);
  for (const at of transitions) for (let day = -1; day <= 1; day++) dates.add(iso(at + day * 86_400_000).slice(0, 10));
  for (let year = 2026; year <= 2036; year++)
    for (let day = 29; day <= 36; day++) dates.add(iso(Date.UTC(year, 11, day)).slice(0, 10));
  for (const date of [...dates].sort())
    romeStart[date] = Array.from({ length: 24 }, (_, hour) => calendar.romeStart(date, hour));

  const output: CalendarOracle = {
    transitions: transitions.map(iso),
    romeStart,
    slotStarts: Object.fromEntries(Object.entries(slotStarts).sort(([a], [b]) => a.localeCompare(b))),
    dayBounds: Object.fromEntries(Object.entries(dayBounds).sort(([a], [b]) => a.localeCompare(b))),
    samples,
  };
  emit(new URL("calendar.json", OUTPUT), { generatedBy: GENERATED_BY, ...output });
}

// The old localDB() wraps a failing 0006 migration in a dedicated error. Provoke it for real: a database that
// has 0001-0005 applied and two proposals sharing one Telegram message, so the unique binding cannot be built.
function bindingError(): MigrationsOracle["bindingError"] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "record-oracles-binding-"));
  const file = path.join(dir, "conflict.sqlite");
  try {
    const seed = new DatabaseSync(file);
    for (const name of ["0001_shared", "0002_accounts", "0003_auction", "0004_completion_overrides", "0005_telegram"])
      seed.exec(fs.readFileSync(new URL(`../../../migrations/${name}.sql`, import.meta.url), "utf8"));
    seed.exec(`INSERT INTO proposal_instances VALUES ('a','s1','2026-01-01T00:00:00Z','d','c',1,0,1,'t','t'),('b','s2','2026-01-01T00:00:00Z','d','c',1,0,1,'t','t');
      INSERT INTO telegram_outbox(proposal_id,state,message_id,chat_id,bot_id,updated_at) VALUES ('a','synced',5,'-1',9,'t'),('b','synced',5,'-1',9,'t')`);
    seed.close();
    let thrown: Error | undefined;
    try {
      localDB(file);
    } catch (error) {
      thrown = error as Error;
    }
    assert.ok(thrown, "the old localDB must reject a conflicting Telegram binding");
    assert.ok(thrown.cause instanceof Error, "the old error carries the SQLite error as its cause");
    const check = new DatabaseSync(file);
    const bindingTable = check.prepare("SELECT 1 FROM sqlite_master WHERE name='telegram_message_binding'").get();
    check.close();
    assert.equal(bindingTable, undefined, "the old failure leaves no binding table behind");
    return { message: thrown.message, causeIsError: true, bindingTableCreated: false };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function migrations(): Promise<void> {
  const read: string[] = [];
  const executed: string[] = [];
  const instances: DatabaseSync[] = [];
  const readFile = fs.readFileSync;
  const exec = DatabaseSync.prototype.exec;
  (fs as { readFileSync: unknown }).readFileSync = ((target: fs.PathOrFileDescriptor, ...rest: never[]) => {
    const name = String(target).match(/\/migrations\/([^/]+)\.sql$/)?.[1];
    if (name) read.push(name);
    return (readFile as (...args: unknown[]) => unknown)(target, ...rest);
  }) as typeof fs.readFileSync;
  DatabaseSync.prototype.exec = function (this: DatabaseSync, sql: string) {
    if (!instances.includes(this)) instances.push(this);
    executed.push(sql);
    return exec.call(this, sql);
  };
  let db: ReturnType<typeof localDB>;
  let enabled: number;
  try {
    db = localDB();
    enabled = (instances[0]?.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys;
  } finally {
    (fs as { readFileSync: unknown }).readFileSync = readFile;
    DatabaseSync.prototype.exec = exec;
  }
  const rows = (await db
    .prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
    .all()) as unknown as { results: { type: string; name: string; sql: string | null }[] };
  db.close();
  const pragma = executed.find((sql) => /^PRAGMA foreign_keys/.test(sql));
  assert.ok(pragma);
  const output: MigrationsOracle = {
    order: read,
    foreignKeysPragma: pragma,
    foreignKeysEnabled: enabled,
    schema: rows.results.map((row) => ({ type: row.type, name: row.name, sql: row.sql as string })),
    bindingError: bindingError(),
  };
  assert.equal(output.order.length, 12);
  assert.equal(enabled, 1);
  assert.ok(output.schema.length > 30 && output.schema.every((row) => row.sql));
  emit(new URL("migrations.json", OUTPUT), { generatedBy: GENERATED_BY, ...output });
}

// Rollback safety: what the NEW sealer writes must be what the OLD code can open, byte for byte. The old sealed()
// takes its IV from the global crypto.getRandomValues, so that is forced to a fixed value in this process only
// (account.mjs is not edited) and restored straight after.
const SEAL_KEY = "0123456789abcdef".repeat(4);
const SEAL_CASES: readonly Omit<DeterministicSeal, "sealed">[] = [
  {
    key: SEAL_KEY,
    iv: "000102030405060708090a0b",
    accountId: "acct-fixture-1",
    kind: "access",
    plaintext: "fixture-access-token",
  },
  {
    key: SEAL_KEY,
    iv: "000102030405060708090a0b",
    accountId: "acct-fixture-1",
    kind: "refresh",
    plaintext: "fixture-refresh-token",
  },
  {
    key: SEAL_KEY,
    iv: "ffffffffffffffffffffffff",
    accountId: "acct-fixture-2",
    kind: "access",
    plaintext: "tökén-ünïcode-✓",
  },
  {
    key: SEAL_KEY,
    iv: "00000000000000000000000f",
    accountId: "acct|with|bars",
    kind: "refresh",
    plaintext: "x".repeat(300),
  },
  { key: SEAL_KEY, iv: "a1b2c3d4e5f60718293a4b5c", accountId: "acct-fixture-3", kind: "access", plaintext: "" },
  {
    key: "ab".repeat(32),
    iv: "0f1e2d3c4b5a69788796a5b4",
    accountId: "acct-fixture-1",
    kind: "access",
    plaintext: "fixture-access-token",
  },
];

async function deterministicSeals(): Promise<DeterministicSeal[]> {
  const original = Object.getOwnPropertyDescriptor(globalThis.crypto, "getRandomValues");
  const seals: DeterministicSeal[] = [];
  try {
    for (const entry of SEAL_CASES) {
      const iv = Uint8Array.from(entry.iv.match(/../g) as RegExpMatchArray, (byte) => parseInt(byte, 16));
      assert.equal(iv.length, 12);
      let calls = 0;
      Object.defineProperty(globalThis.crypto, "getRandomValues", {
        configurable: true,
        writable: true,
        value: (array: Uint8Array) => {
          calls++;
          assert.equal(array.length, 12, "the old sealer draws exactly one 12-byte IV");
          array.set(iv);
          return array;
        },
      });
      const sealed = (await Accounts.sealed(
        { BNET_TOKEN_KEY: entry.key },
        entry.accountId,
        entry.kind,
        entry.plaintext,
      )) as string;
      assert.equal(calls, 1, "the stubbed random source must have been used");
      assert.equal(sealed.split(".")[0], Buffer.from(iv).toString("base64"));
      seals.push({ ...entry, sealed });
    }
  } finally {
    if (original) Object.defineProperty(globalThis.crypto, "getRandomValues", original);
    else delete (globalThis.crypto as { getRandomValues?: unknown }).getRandomValues;
  }
  for (const seal of seals)
    assert.equal(
      await Accounts.sealed({ BNET_TOKEN_KEY: seal.key }, seal.accountId, seal.kind, seal.sealed, true),
      seal.plaintext,
    );
  const again = await Promise.all(
    [0, 1].map(() => Accounts.sealed({ BNET_TOKEN_KEY: SEAL_KEY }, "acct", "access", "same")),
  );
  assert.notEqual(again[0], again[1], "the stubbed random source must be gone again");
  return seals;
}

async function sealing(): Promise<void> {
  const frozen = JSON.parse(fs.readFileSync(VECTORS, "utf8")) as {
    generatedBy: string;
    vectors: { key: string; accountId: string; kind: "access" | "refresh"; plaintext: string; sealed: string }[];
  };
  const outcome = async (run: () => Promise<unknown>): Promise<string> =>
    run().then(
      () => "ok",
      (error: Error) => error.name,
    );
  const rejections: SealerRejection[] = [];
  const WRONG_KEY = "ab".repeat(32);
  for (const vector of frozen.vectors) {
    const env = { BNET_TOKEN_KEY: vector.key };
    assert.equal(await Accounts.sealed(env, vector.accountId, vector.kind, vector.sealed, true), vector.plaintext);
    const [iv, body] = vector.sealed.split(".") as [string, string];
    const other: "access" | "refresh" = vector.kind === "access" ? "refresh" : "access";
    const tail = body.slice(-1) === "A" ? "B" : "A";
    const cases: [string, string, string, "access" | "refresh", string][] = [
      ["another account", vector.key, vector.accountId + "x", vector.kind, vector.sealed],
      ["another kind", vector.key, vector.accountId, other, vector.sealed],
      ["another key", WRONG_KEY, vector.accountId, vector.kind, vector.sealed],
      [
        "first body byte flipped",
        vector.key,
        vector.accountId,
        vector.kind,
        iv + "." + (body.startsWith("A") ? "B" : "A") + body.slice(1),
      ],
      ["last body byte flipped", vector.key, vector.accountId, vector.kind, iv + "." + body.slice(0, -1) + tail],
      [
        "iv flipped",
        vector.key,
        vector.accountId,
        vector.kind,
        (iv.startsWith("A") ? "B" : "A") + iv.slice(1) + "." + body,
      ],
      [
        "body truncated",
        vector.key,
        vector.accountId,
        vector.kind,
        iv + "." + body.slice(0, Math.max(4, body.length - 8)),
      ],
      ["missing body", vector.key, vector.accountId, vector.kind, iv],
      ["empty value", vector.key, vector.accountId, vector.kind, ""],
      ["not base64", vector.key, vector.accountId, vector.kind, "!!!.!!!"],
    ];
    for (const [why, key, accountId, kind, value] of cases) {
      const name = await outcome(() => Accounts.sealed({ BNET_TOKEN_KEY: key }, accountId, kind, value, true));
      assert.notEqual(name, "ok", `${why} must be rejected by the old code`);
      rejections.push({ key, accountId, kind, value, why, errorName: name });
    }
  }
  const first = frozen.vectors[0];
  assert.ok(first);
  const malformedKeys: MalformedKey[] = [];
  const keys: (string | null)[] = [null, "", "a", "abc", "zz".repeat(32), "0".repeat(63), "0".repeat(62), "zz"];
  for (const key of keys) {
    const env = { BNET_TOKEN_KEY: key ?? undefined } as unknown as { BNET_TOKEN_KEY: string };
    malformedKeys.push({
      key,
      operation: "seal",
      outcome: await outcome(() => Accounts.sealed(env, "acct", "access", "x")),
    });
    malformedKeys.push({
      key,
      operation: "open",
      outcome: await outcome(() => Accounts.sealed(env, first.accountId, first.kind, first.sealed, true)),
    });
  }
  assert.ok(
    malformedKeys.some((entry) => entry.outcome === "ok") && malformedKeys.some((entry) => entry.outcome !== "ok"),
  );
  emit(VECTORS, {
    generatedBy: `backend/account.mjs sealed() via ${GENERATED_BY}; test-only key`,
    vectors: frozen.vectors,
    deterministic: await deterministicSeals(),
    rejections,
    malformedKeys,
  });
}

strings();
sqlStatements();
accounts();
auction();
booking();
collection();
telegram();
calendarOracle();
await migrations();
await sealing();

let drift = false;
for (const [location, content] of files) {
  const current = fs.existsSync(location) ? fs.readFileSync(location, "utf8") : null;
  if (check) {
    if (current !== content) {
      drift = true;
      console.error(`${location}: differs from what the old code produces`);
    }
    continue;
  }
  fs.mkdirSync(path.dirname(location), { recursive: true });
  fs.writeFileSync(location, content);
  console.log(`${location.split("/backend/")[1]}: ${content.length} bytes`);
}
if (drift) process.exit(1);
