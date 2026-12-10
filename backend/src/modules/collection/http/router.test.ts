import assert from "node:assert/strict";
import { test } from "node:test";
import { createNodeSqliteDatabase } from "../../../platform/node/sqlite-database.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { createTestDeps, fixedJwks } from "../../../testing/fakes.ts";
import type { AccountActor, AccountsApi } from "../../accounts/application/public.ts";
import { handle } from "../../../testing/legacy/worker.ts";
import { createCollectionDeps } from "../infrastructure/collection-deps.ts";
import { createCollectionRouter } from "./router.ts";

const ctx = { now: new Date("2026-12-05T20:00:00Z"), cors: {} };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const ENABLED = {
  COLLECTION_ENABLED: "true",
  GITHUB_COLLECTION_TOKEN: "test-only-not-real",
  APP_URL: "https://fixture/app/",
};

function token() {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "https://fixture/collection",
    repository: "mbarisione/GuildBase",
    repository_id: "1477827028",
    repository_owner_id: "161491242",
    ref: "refs/heads/main",
    workflow_ref: "mbarisione/GuildBase/.github/workflows/update.yml@refs/heads/main",
    event_name: "schedule",
    run_id: "5",
    iat: now,
    exp: now + 300,
  };
  return `${encode({ alg: "RS256", kid: "fixture" })}.${encode(claims)}.${encode("signature")}`;
}

function setup(bindings: Record<string, unknown> = ENABLED, owned: string[] = ["a"]) {
  const db = createNodeSqliteDatabase();
  const { core } = createTestDeps({
    bindings,
    db,
    jwks: fixedJwks([{ kid: "fixture", kty: "RSA" }]),
    http: { collection: async () => new Response(null, { status: 204 }) },
  });
  const calls: string[] = [];
  const accounts: Pick<AccountsApi, "authorize" | "owned"> = {
    authorize: async (_request, now) => {
      calls.push("authorize");
      assert.ok(now instanceof Date);
      if (!_request.headers.has("Cookie")) throw new AppError(401, "Accedi con il tuo account.");
      return {} as AccountActor;
    },
    owned: async () => {
      calls.push("owned");
      return owned;
    },
  };
  const deps = { ...createCollectionDeps(core), verifyRs256: async () => true };
  return { route: createCollectionRouter(deps, accounts), calls, db };
}

const member = { Cookie: "session=1" };
const call = (route: ReturnType<typeof setup>["route"], path: string, init: RequestInit = {}) =>
  route(new Request("https://fixture" + path, init), ctx);
const signed = (body: string, method = "POST") => ({
  method,
  headers: { Authorization: `Bearer ${token()}` },
  body,
});

async function error(response: Response | null) {
  assert.ok(response);
  return { status: response.status, body: (await response.json()) as { error: string }, headers: response.headers };
}

test("paths outside /collection/ are not handled", async () => {
  const { route, calls } = setup();
  for (const path of ["/collection", "/collections/x", "/agenda", "/app/"])
    assert.equal(await call(route, path), null, path);
  assert.deepEqual(calls, []);
});

test("a disabled collection answers every /collection/ path with its own 503 envelope", async () => {
  const { route, calls } = setup({});
  const result = await error(await call(route, "/collection/pipeline/claim", { method: "POST" }));
  assert.equal(result.status, 503);
  assert.deepEqual(result.body, { error: "Aggiornamento Blizzard non ancora configurato." });
  assert.equal(result.headers.get("Cache-Control"), "no-store");
  assert.equal(result.headers.get("X-Content-Type-Options"), null);
  assert.equal(result.headers.get("Content-Type"), "application/json");
  assert.deepEqual(calls, []);
});

test("member routes authenticate first, then require an owned character, then check the method", async () => {
  const signedOut = setup();
  assert.deepEqual((await error(await call(signedOut.route, "/collection/status"))).body, {
    error: "Accedi con il tuo account.",
  });
  assert.equal((await error(await call(signedOut.route, "/collection/nope", { method: "DELETE" }))).status, 401);

  const unverified = setup(ENABLED, []);
  const forbidden = await error(
    await call(unverified.route, "/collection/refresh", { method: "POST", headers: member }),
  );
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.error, "È richiesto un personaggio verificato del roster.");

  const verified = setup();
  const wrongMethod = await error(
    await call(verified.route, "/collection/refresh", { method: "GET", headers: member }),
  );
  assert.deepEqual([wrongMethod.status, wrongMethod.body.error], [405, "Metodo non supportato."]);
  assert.equal((await error(await call(verified.route, "/collection/unknown", { headers: member }))).status, 405);
  assert.equal(
    (await error(await call(verified.route, "/collection/status", { method: "POST", headers: member }))).status,
    405,
  );
});

test("refresh answers 202 with the shared flag and status answers the current job", async () => {
  const { route } = setup();
  const started = await call(route, "/collection/refresh", { method: "POST", headers: member });
  assert.equal(started?.status, 202);
  const body = (await started?.json()) as { job: { state: string; request_id: string }; shared: boolean };
  assert.equal(body.shared, false);
  assert.equal(body.job.state, "queued");
  const read = await call(route, `/collection/status?request_id=${body.job.request_id}`, { headers: member });
  assert.equal(read?.status, 200);
  assert.equal(read?.headers.get("Cache-Control"), "no-store");
  assert.equal(((await read?.json()) as { job: { request_id: string } }).job.request_id, body.job.request_id);
});

test("refresh without a GitHub token is a 503 with the start message", async () => {
  const { route } = setup({ COLLECTION_ENABLED: "true" });
  const result = await error(await call(route, "/collection/refresh", { method: "POST", headers: member }));
  assert.deepEqual([result.status, result.body.error], [503, "Avvio raccolta non configurato."]);
});

test("pipeline calls check the method, then the signed identity, before reading the body", async () => {
  const { route, calls } = setup();
  const wrongMethod = await error(await call(route, "/collection/pipeline/claim", { method: "GET" }));
  assert.deepEqual([wrongMethod.status, wrongMethod.body.error], [405, "Metodo non supportato."]);
  const unsigned = await error(await call(route, "/collection/pipeline/claim", { method: "POST", body: "{" }));
  assert.deepEqual([unsigned.status, unsigned.body.error], [401, "Identità della raccolta non verificata (token)."]);
  assert.deepEqual(calls, []);
});

test("pipeline bodies above 5,500,000 characters are a 413 and invalid JSON is the generic 503", async () => {
  const { route } = setup();
  const padded = (length: number) => `{"pad":"${"x".repeat(length - 10)}"}`;
  const atLimit = padded(5_500_000);
  assert.equal(atLimit.length, 5_500_000);
  const accepted = await call(route, "/collection/pipeline/claim", signed(atLimit));
  assert.equal(accepted?.status, 200);
  const unparsable = await error(await call(route, "/collection/pipeline/claim", signed("x".repeat(5_500_000))));
  assert.deepEqual(
    [unparsable.status, unparsable.body.error],
    [503, "Aggiornamento non disponibile. Ultimi dati conservati."],
  );
  const over = padded(5_500_001);
  assert.equal(over.length, 5_500_001);
  const large = await error(await call(route, "/collection/pipeline/claim", signed(over)));
  assert.deepEqual([large.status, large.body.error], [413, "Snapshot fuori limite."]);
  const invalid = await error(await call(route, "/collection/pipeline/claim", signed("{")));
  assert.deepEqual(
    [invalid.status, invalid.body.error],
    [503, "Aggiornamento non disponibile. Ultimi dati conservati."],
  );
  const nothing = await error(await call(route, "/collection/pipeline/claim", signed("null")));
  assert.equal(nothing.status, 503);
});

test("signed claims create a running job and unknown pipeline operations are a 404 after verification", async () => {
  const { route } = setup();
  const claimed = await call(route, "/collection/pipeline/claim", signed("{}"));
  assert.equal(claimed?.status, 200);
  const body = (await claimed?.json()) as { collect: boolean; job: { state: string; run_id: string } };
  assert.deepEqual([body.collect, body.job.state, body.job.run_id], [true, "running", "5"]);
  for (const path of ["/collection/pipeline/nope", "/collection/pipeline/claim/", "/collection/pipeline/"]) {
    const missing = await error(await call(route, path, signed("{}")));
    assert.deepEqual([missing.status, missing.body.error], [404, "Operazione non disponibile."], path);
  }
  const outcome = await error(await call(route, "/collection/pipeline/finish", signed("{}")));
  assert.deepEqual([outcome.status, outcome.body.error], [400, "Esito raccolta non valido."]);
});

test("collection responses never carry CORS headers, even when the request context has them", async () => {
  const cors = { "Access-Control-Allow-Origin": "https://fixture", Vary: "Origin" };
  const { route } = setup();
  const withCors = (path: string, init: RequestInit) =>
    route(new Request("https://fixture" + path, init), { ...ctx, cors });
  const responses = [
    await withCors("/collection/refresh", { method: "POST", headers: member }),
    await withCors("/collection/status", { headers: member }),
    await withCors("/collection/pipeline/claim", signed("{}")),
    await withCors("/collection/pipeline/claim", signed("{")),
    await withCors("/collection/status", { method: "POST", headers: member }),
    await withCors("/collection/pipeline/claim", { method: "GET" }),
    await withCors("/collection/pipeline/claim", { method: "POST" }),
    await setup({}).route(new Request("https://fixture/collection/status"), { ...ctx, cors }),
  ];
  assert.deepEqual(
    responses.map((response) => response?.status),
    [202, 200, 200, 503, 405, 405, 401, 503],
  );
  for (const response of responses) {
    assert.deepEqual([...(response?.headers.keys() ?? [])].sort(), ["cache-control", "content-type"]);
    assert.equal(response?.headers.get("Cache-Control"), "no-store");
    assert.equal(response?.headers.get("Content-Type"), "application/json");
  }
});

test("through the whole app the collection answers carry no CORS headers even for an allowed origin", async () => {
  const db = createNodeSqliteDatabase();
  const bindings = { COLLECTION_ENABLED: "true", APP_URL: "https://fixture/app/" };
  const get = async (env: Record<string, string>, path: string, method = "GET") => {
    const handled = await handle(
      new Request("https://fixture" + path, { method, headers: { Origin: "https://fixture" } }),
      { DB: db, ...env },
      ctx.now,
    );
    return handled;
  };
  const unsigned = await get(bindings, "/collection/pipeline/claim", "POST");
  const disabled = await get({}, "/collection/status");
  const booking = await get(bindings, "/agenda");
  assert.equal(booking.headers.get("Access-Control-Allow-Origin"), "https://fixture");
  for (const response of [unsigned, disabled]) {
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal(response.headers.get("Vary"), null);
    assert.equal(response.headers.get("X-Content-Type-Options"), null);
    assert.equal(response.headers.get("Content-Type"), "application/json");
  }
  assert.equal(unsigned.status, 401);
  assert.equal(disabled.status, 503);
  db.close();
});
