import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError } from "../../../shared/domain/app-error.ts";
import type { AccountActor } from "../../accounts/application/public.ts";
import type { BookingDeps } from "../application/ports.ts";
import { createBookingRouter } from "./router.ts";

const NOW = new Date("2026-12-05T20:00:00.000Z");
const CORS = { "Access-Control-Allow-Origin": "https://fixture.invalid", Vary: "Origin" };
const HOST = "https://fixture.invalid";
const MEMBER = { id: "user-a", organizer: false } as AccountActor;
const ORGANIZER = { id: "user-o", organizer: true } as AccountActor;

interface Options {
  actor?: AccountActor | null;
  owned?: string[];
  proposal?: object | null;
}

function setup({ actor = MEMBER, owned = ["a"], proposal = { slot: "s", is_current: 1 } }: Options = {}) {
  const calls: string[] = [];
  const deps = {
    accounts: {
      session: async () => (calls.push("session"), actor),
      csrf: () => void calls.push("csrf"),
      refreshOwnership: async () => void calls.push("refresh"),
      owned: async () => owned,
      assertOwned: async () => void calls.push("assertOwned"),
      me: async () => ({ id: "me" }),
    },
    publication: { roster: async () => ({ members: [{ id: 7, name: "Seven" }, { id: "8" }] }) },
    telegram: { readProposal: async () => proposal, status: () => "active" },
    repository: {
      agendaRows: async () => ({
        groups: [],
        reservations: [],
        completions: [],
        overrides: [],
        hiddenCharacterIds: [],
      }),
      participantDirectory: async () => ({ participants: [{ id: "p" }], associations: [] }),
    },
    command: { commit: async () => (calls.push("commit"), { kind: "committed" }) },
  } as unknown as BookingDeps;
  const route = createBookingRouter(deps);
  const call = async (method: string, path: string, init: { body?: string; origin?: string } = {}) => {
    return route(
      new Request(HOST + path, {
        method,
        headers: init.origin ? { Origin: init.origin } : {},
        ...(init.body === undefined ? {} : { body: init.body }),
      }),
      { now: NOW, cors: CORS },
    );
  };
  return { call, calls };
}

const failure = (status: number, message: string) => (error: unknown) =>
  error instanceof AppError && error.status === status && error.message === message;

test("the organizer redirect, the agenda and maintenance answer before any session lookup", async () => {
  const { call, calls } = setup({ actor: null });
  const redirect = (await call("GET", "/organizer/")) as Response;
  assert.equal(redirect.status, 303);
  assert.equal(redirect.headers.get("Location"), "https://fixture.invalid/app/#account");
  const agenda = (await call("GET", "/agenda/")) as Response;
  assert.equal(agenda.status, 200);
  assert.equal(agenda.headers.get("Access-Control-Allow-Origin"), CORS["Access-Control-Allow-Origin"]);
  assert.equal(((await agenda.json()) as { timezone: string }).timezone, "Europe/Rome");
  const maintenance = (await call("POST", "/maintenance")) as Response;
  assert.deepEqual(await maintenance.json(), { ok: true });
  assert.equal(maintenance.headers.get("Vary"), "Origin");
  assert.deepEqual(calls, []);
});

test("signed-out callers get 401 before the method, size, shape or path checks", async () => {
  const { call } = setup({ actor: null });
  for (const [method, path, body] of [
    ["GET", "/nope", undefined],
    ["DELETE", "/me", undefined],
    ["POST", "/nope", "x".repeat(9000)],
    ["POST", "/reserve", "{"],
  ] as const)
    await assert.rejects(
      call(method, path, { ...(body === undefined ? {} : { body }) }),
      failure(401, "Accedi con Battle.net per continuare."),
    );
});

test("authorization checks run in the order session, origin, organizer role, CSRF", async () => {
  const wrongOrigin = setup({ actor: MEMBER });
  await assert.rejects(
    wrongOrigin.call("POST", "/admin/correct", { origin: "https://evil.test", body: "{}" }),
    failure(403, "Apri il tuo account sul dominio personale GuildBase."),
  );
  assert.deepEqual(wrongOrigin.calls, ["session"]);
  const member = setup({ actor: MEMBER });
  await assert.rejects(
    member.call("GET", "/admin/roster", { origin: HOST }),
    failure(403, "Ruolo organizzatore richiesto."),
  );
  assert.deepEqual(member.calls, ["session"]);
  const organizer = setup({ actor: ORGANIZER });
  await organizer.call("POST", "/maintenance");
  await assert.rejects(organizer.call("POST", "/nope", { body: "{}" }), failure(404, "Operazione non trovata."));
  assert.deepEqual(organizer.calls, ["session", "csrf"]);
});

test("CSRF is skipped for GET requests", async () => {
  const { call, calls } = setup();
  await call("GET", "/me");
  assert.deepEqual(calls, ["session"]);
});

test("after authorization: 405, then 413, then 400, then ownership, then 404", async () => {
  const { call } = setup();
  const rejected = (method: string, path: string, body?: string) =>
    call(method, path, { ...(body === undefined ? {} : { body }) }).then(
      () => undefined,
      (error: unknown) => error,
    );
  assert.ok(failure(405, "Metodo non supportato.")(await rejected("GET", "/nope")));
  assert.ok(failure(405, "Metodo non supportato.")(await rejected("GET", "/propose")));
  assert.ok(failure(405, "Metodo non supportato.")(await rejected("DELETE", "/me")));
  assert.ok(failure(413, "Richiesta troppo grande.")(await rejected("POST", "/nope", "x".repeat(8193))));
  assert.ok(failure(400, "Richiesta non valida.")(await rejected("POST", "/nope", "{")));
  assert.ok(failure(400, "Richiesta non valida.")(await rejected("POST", "/nope", "[]")));
  assert.ok(failure(400, "Richiesta non valida.")(await rejected("POST", "/nope", "null")));
  assert.ok(failure(404, "Operazione non trovata.")(await rejected("POST", "/nope", "{}")));
  assert.ok(failure(404, "Operazione non trovata.")(await rejected("POST", "/nope/", "{}")));
  assert.ok(failure(404, "Operazione non trovata.")(await rejected("POST", "/agenda", "{}")));
});

test("the size limit counts UTF-16 characters, so exactly 8192 is accepted", async () => {
  const { call } = setup();
  const padded = (length: number) => `{"p":"${"é".repeat(length - 8)}"}`;
  assert.equal(padded(8192).length, 8192);
  await assert.rejects(call("POST", "/nope", { body: padded(8192) }), failure(404, "Operazione non trovata."));
  await assert.rejects(call("POST", "/nope", { body: padded(8193) }), failure(413, "Richiesta troppo grande."));
});

test("character ownership is asserted before the path whitelist", async () => {
  const { call, calls } = setup();
  await assert.rejects(
    call("POST", "/nope", { body: '{"character_id":"a"}' }),
    failure(404, "Operazione non trovata."),
  );
  assert.deepEqual(calls, ["session", "csrf", "assertOwned"]);
});

test("a proposal link needs a verified character and a live proposal", async () => {
  const id = "a".repeat(32);
  const none = setup({ owned: [] });
  await assert.rejects(
    none.call("GET", `/proposals/${id}`),
    failure(403, "È richiesto un personaggio verificato del roster."),
  );
  const gone = setup({ proposal: null });
  await assert.rejects(gone.call("GET", `/proposals/${id}`), failure(404, "Proposta scaduta o non disponibile."));
  const live = setup();
  const response = (await live.call("GET", `/proposals/${id}/`)) as Response;
  assert.deepEqual(await response.json(), { status: "active", proposal: { slot: "s", is_current: 1 } });
  assert.deepEqual(live.calls, ["session", "refresh"]);
  const short = setup();
  await assert.rejects(short.call("GET", "/proposals/abc"), failure(405, "Metodo non supportato."));
});

test("organizer reads: roster ids become strings, participants and /me pass through", async () => {
  const { call } = setup({ actor: ORGANIZER });
  const roster = (await call("GET", "/admin/roster")) as Response;
  assert.deepEqual(await roster.json(), { members: [{ id: "7", name: "Seven" }, { id: "8" }] });
  const participants = (await call("GET", "/admin/participants")) as Response;
  assert.deepEqual(await participants.json(), { participants: [{ id: "p" }], associations: [] });
  const me = (await call("GET", "/me")) as Response;
  assert.deepEqual(await me.json(), { id: "me" });
});

test("a successful command answers with the agenda and the request's CORS headers", async () => {
  const { call, calls } = setup();
  const response = (await call("POST", "/cancel", {
    body: '{"request_id":"request-0001","slot":"s","revision":1}',
  })) as Response;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), CORS["Access-Control-Allow-Origin"]);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.ok(calls.includes("commit"));
});
