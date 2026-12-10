import assert from "node:assert/strict";
import { test } from "node:test";
import { createNodeSqliteDatabase } from "../../../platform/node/sqlite-database.ts";
import type { HttpClient } from "../../../shared/application/http-client.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { createTestDeps } from "../../../testing/fakes.ts";
import { createCollectionDeps } from "../infrastructure/collection-deps.ts";
import { claim, finish, requestRefresh, status, type FinishBody } from "./jobs.ts";

const ENABLED = { COLLECTION_ENABLED: "true", GITHUB_COLLECTION_TOKEN: "test-only-not-real", COLLECTION_REF: "main" };

function setup(bindings: Record<string, unknown> = {}, collection?: HttpClient, background = true) {
  const db = createNodeSqliteDatabase();
  const test = createTestDeps({
    bindings: { ...ENABLED, ...bindings },
    db,
    http: collection ? { collection } : {},
    background: background ? undefined : false,
  });
  return { db, ...test, deps: createCollectionDeps(test.core) };
}

const noContent: HttpClient = async () => new Response(null, { status: 204 });
const failsWith = (status: number, message: string | RegExp) => (error: unknown) =>
  error instanceof AppError &&
  error.status === status &&
  (typeof message === "string" ? error.message === message : message.test(error.message));

async function claimed(context: ReturnType<typeof setup>, runId = "1") {
  const result = await claim(context.deps, runId, null);
  assert.ok(result.job);
  return result.job;
}

test("starting without a GitHub token is a 503 before any database access", async () => {
  const { deps } = setup({ GITHUB_COLLECTION_TOKEN: undefined });
  await assert.rejects(requestRefresh(deps), failsWith(503, "Avvio raccolta non configurato."));
});

test("a refresh dispatches the workflow once, through the collection client and background tasks", async () => {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const context = setup({ GUILDBASE_ENV: "test", COLLECTION_REF: "release" }, async (url, init) => {
    requests.push({ url, init });
    return new Response(null, { status: 204 });
  });
  const first = await requestRefresh(context.deps);
  const second = await requestRefresh(context.deps);
  await (context.background as { settled(): Promise<void> }).settled();
  assert.equal(first.shared, false);
  assert.equal(second.shared, true);
  assert.equal(first.job?.state, "queued");
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0]?.url,
    "https://api.github.com/repos/mbarisione/GuildBase/actions/workflows/update.yml/dispatches",
  );
  const headers = requests[0]?.init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer test-only-not-real");
  assert.equal(headers["User-Agent"], "MAGAZ-collector");
  assert.deepEqual(JSON.parse(requests[0]?.init?.body as string), {
    ref: "release",
    inputs: { target: "test", request_id: first.job?.request_id },
  });
});

test("without background tasks the dispatch finishes before the response", async () => {
  let calls = 0;
  const context = setup(
    {},
    async () => {
      calls += 1;
      return new Response(null, { status: 204 });
    },
    false,
  );
  await requestRefresh(context.deps);
  assert.equal(calls, 1);
});

test("a rate-limited dispatch fails the queued job and holds new starts back for at least a minute", async () => {
  const context = setup(
    {},
    async () => new Response("{}", { status: 403, headers: { "X-RateLimit-Remaining": "0", "Retry-After": "5" } }),
    false,
  );
  await requestRefresh(context.deps);
  const row = await context.db
    .prepare("SELECT * FROM collection_job")
    .first<{ state: string; retry_at: number; error: string }>();
  assert.equal(row?.state, "failed");
  assert.equal(row?.error, "GitHub temporaneamente al limite. Riprova più tardi.");
  assert.ok((row?.retry_at ?? 0) >= Date.now() + 55_000);
  await assert.rejects(
    requestRefresh(context.deps),
    failsWith(503, "GitHub temporaneamente al limite. Riprova più tardi."),
  );
});

test("a client error from GitHub is recorded with its status and a server error is left ambiguous", async () => {
  const rejected = setup({}, async () => new Response("no", { status: 404 }), false);
  await requestRefresh(rejected.deps);
  assert.equal(
    (await rejected.db.prepare("SELECT error FROM collection_job").first<{ error: string }>())?.error,
    "Avvio raccolta non riuscito (GitHub HTTP 404).",
  );
  const ambiguous = setup({}, async () => new Response("no", { status: 502 }), false);
  await requestRefresh(ambiguous.deps);
  assert.equal(
    (await ambiguous.db.prepare("SELECT state FROM collection_job").first<{ state: string }>())?.state,
    "queued",
  );
});

test("a signed claim without a request creates a running job and a second claim joins nothing", async () => {
  const context = setup({}, noContent);
  const first = await claim(context.deps, "1", null);
  assert.equal(first.collect, true);
  assert.equal(first.job?.state, "running");
  const second = await claim(context.deps, "2", null);
  assert.equal(second.collect, false);
  assert.equal(second.job?.run_id, "1");
});

test("claims for another request or for an already finished request do not collect", async () => {
  const context = setup({}, noContent);
  const job = await claimed(context);
  assert.equal((await claim(context.deps, "2", "33333333-3333-3333-3333-333333333333")).collect, false);
  assert.equal((await claim(context.deps, "2", job.request_id)).collect, false);
  assert.deepEqual(await claim(setup().deps, "1", "33333333-3333-3333-3333-333333333333"), {
    collect: false,
    job: null,
  });
});

test("finish validates the outcome, the request and the run before writing", async () => {
  const context = setup({ GUILDBASE_ENV: "test" }, noContent);
  const job = await claimed(context);
  const body = (patch: Record<string, unknown>) => ({ request_id: job.request_id, ...patch }) as FinishBody;
  await assert.rejects(finish(context.deps, "1", body({})), failsWith(400, "Esito raccolta non valido."));
  await assert.rejects(
    finish(context.deps, "1", { request_id: "other", success: false }),
    failsWith(409, "Raccolta superata da una nuova richiesta."),
  );
  await assert.rejects(
    finish(context.deps, "2", body({ success: false })),
    failsWith(409, "Raccolta superata da una nuova richiesta."),
  );
  await assert.rejects(
    finish(context.deps, "1", body({ success: true, observed_at: "nonsense" })),
    failsWith(400, "Rilevazione non valida."),
  );
  await assert.rejects(
    finish(context.deps, "1", body({ success: true, observed_at: "2000-01-01T00:00:00Z" })),
    failsWith(400, "Rilevazione non valida."),
  );
});

test("test-environment snapshots are checked for count, usability, name and size in that order", async () => {
  const context = setup({ GUILDBASE_ENV: "test" }, noContent);
  const job = await claimed(context);
  const at = new Date().toISOString();
  const site = JSON.stringify({ members: [{ id: "1" }], scan: { status: "ok" }, last_success_at: at });
  const send = (snapshots: unknown) =>
    finish(context.deps, "1", { request_id: job.request_id, success: true, observed_at: at, snapshots } as FinishBody);
  await assert.rejects(send(undefined), failsWith(400, "Snapshot mancanti."));
  await assert.rejects(send([{ name: "site.json", body: site }]), failsWith(400, "Snapshot mancanti."));
  await assert.rejects(
    send(new Array(4).fill({ name: "site.json", body: site })),
    failsWith(400, "Snapshot mancanti."),
  );
  await assert.rejects(
    send([
      { name: "site.json", body: JSON.stringify({ members: [], scan: { status: "ok" } }) },
      { name: "dashboard.json", body: "{}" },
    ]),
    failsWith(400, "Snapshot inutilizzabile."),
  );
  await assert.rejects(
    send([
      { name: "site.json", body: site },
      { name: "players.json", body: "{}" },
    ]),
    failsWith(400, "Snapshot fuori limite."),
  );
  await assert.rejects(
    send([
      { name: "site.json", body: site },
      { name: "dashboard.json", body: "x".repeat(1_800_001) },
    ]),
    failsWith(400, "Snapshot fuori limite."),
  );
  await assert.rejects(
    send([
      { name: "site.json", body: site },
      { name: "dashboard.json", body: "{" },
    ]),
    SyntaxError,
  );
  const result = await send([
    { name: "site.json", body: site },
    { name: "dashboard.json", body: "{}" },
  ]);
  assert.equal(result.job?.state, "succeeded");
  assert.equal(result.job?.observed_at, at);
});

test("outside the test environment a finish needs the published site to show the same observation", async () => {
  const at = new Date().toISOString();
  let published = "2000-01-01T00:00:00Z";
  const urls: string[] = [];
  const context = setup({}, async (url, init) => {
    urls.push(url);
    if (url.startsWith("https://mbarisione.github.io/")) {
      assert.equal(new Headers(init?.headers).get("Cache-Control"), "no-cache");
      return Response.json({ last_success_at: published });
    }
    return new Response(null, { status: 204 });
  });
  const job = await claimed(context);
  const body = { request_id: job.request_id, success: true, observed_at: at } as FinishBody;
  await assert.rejects(finish(context.deps, "1", body), failsWith(503, "Pubblicazione non ancora verificata."));
  published = at;
  assert.equal((await finish(context.deps, "1", body)).job?.state, "succeeded");
  assert.match(urls[0] ?? "", new RegExp(`site\\.json\\?collection=${job.request_id}$`));
});

test("a failed run is recorded without any observation and a repeated failure trips the guard", async () => {
  const context = setup({}, noContent);
  const job = await claimed(context);
  const failed = await finish(context.deps, "1", { request_id: job.request_id, success: false });
  assert.equal(failed.job?.state, "failed");
  assert.equal(failed.job?.error, "Raccolta o pubblicazione non riuscita. Ultimi dati conservati.");
  assert.equal(failed.job?.observed_at, null);
  await assert.rejects(
    finish(context.deps, "1", { request_id: job.request_id, success: false }),
    (error: unknown) =>
      error instanceof Error && !(error instanceof AppError) && /CHECK constraint/.test(error.message),
  );
});

test("finish without a job and without a request id is an unexpected error, not a 409", async () => {
  const { deps } = setup();
  await assert.rejects(
    finish(deps, "1", { success: false }),
    (error: unknown) => error instanceof Error && !(error instanceof AppError),
  );
  await assert.rejects(
    finish(deps, "1", { request_id: "x", success: false }),
    failsWith(409, "Raccolta superata da una nuova richiesta."),
  );
});

test("status rejects malformed ids, unknown receipts and serves the stored receipt of a replaced job", async () => {
  const context = setup({}, noContent);
  const first = await claimed(context);
  await finish(context.deps, "1", { request_id: first.request_id, success: false });
  await requestRefresh(context.deps);
  await assert.rejects(status(context.deps, "bad"), failsWith(400, "Identificativo raccolta non valido."));
  await assert.rejects(
    status(context.deps, "44444444-4444-4444-4444-444444444444"),
    failsWith(409, "Esito della raccolta non disponibile. Riprova per verificare la raccolta attiva."),
  );
  const receipt = await status(context.deps, first.request_id);
  assert.equal(receipt.job?.state, "failed");
  assert.equal(receipt.job?.request_id, first.request_id);
});

test("a long-running job is probed once per gate and fails when its workflow already completed", async () => {
  let probes = 0;
  const context = setup({}, async (url) => {
    if (url.includes("/actions/runs/")) {
      probes += 1;
      return Response.json({ id: 1, status: "completed" });
    }
    return new Response(null, { status: 204 });
  });
  const job = await claimed(context);
  await context.db
    .prepare("UPDATE collection_job SET requested_at=?")
    .bind(new Date(Date.now() - 120_000).toISOString())
    .run();
  const result = await status(context.deps, job.request_id);
  assert.equal(result.job?.state, "failed");
  assert.equal(result.job?.error, "Conferma della raccolta non riuscita. Ultimi dati conservati; riprova.");
  assert.equal(probes, 1);
});
