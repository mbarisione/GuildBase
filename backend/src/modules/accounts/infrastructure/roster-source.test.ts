import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError } from "../../../shared/domain/app-error.ts";
import type { HttpRequestInit } from "../../../shared/application/http-client.ts";
import { createRosterSource } from "./roster-source.ts";

const fresh = () => new Date().toISOString();

function client(response: Response) {
  const calls: { url: string; init: HttpRequestInit | undefined }[] = [];
  return {
    calls,
    http: async (url: string, init?: HttpRequestInit) => {
      calls.push({ url, init });
      return response;
    },
  };
}

test("a configured test roster is returned as is and never fetched", async () => {
  const { calls, http } = client(new Response("{}"));
  const roster = { members: [{ id: "1" }] };
  assert.equal(await createRosterSource(http, { TEST_ROSTER: roster }).roster(), roster);
  assert.deepEqual(calls, []);
});

test("the published roster is fetched with a 60 second cache and reduced to the current members", async () => {
  const stamp = fresh();
  const { calls, http } = client(
    Response.json({
      last_success_at: stamp,
      members: [
        { id: "1", freshness: { roster: stamp } },
        { id: "2", freshness: { roster: "2020-01-01T00:00:00Z" } },
      ],
    }),
  );
  const roster = await createRosterSource(http, { ROSTER_URL: "https://roster.test/site.json" }).roster();
  assert.deepEqual(
    roster.members.map((member) => member.id),
    ["1"],
  );
  assert.deepEqual(calls, [{ url: "https://roster.test/site.json", init: { cf: { cacheTtl: 60 } } }]);
});

test("the default roster URL is used when none is configured", async () => {
  const { calls, http } = client(Response.json({ last_success_at: fresh(), members: [] }));
  await createRosterSource(http, {}).roster();
  assert.equal(calls[0]?.url, "https://mbarisione.github.io/GuildBase/data/site.json");
});

test("an unavailable or stale roster is a 503 with the linking messages", async () => {
  await assert.rejects(
    () => createRosterSource(client(new Response("no", { status: 500 })).http, {}).roster(),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 503 &&
      error.message === "Roster non disponibile per verificare le associazioni.",
  );
  await assert.rejects(
    () => createRosterSource(client(Response.json({ members: [] })).http, {}).roster(),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 503 &&
      error.message === "Roster non aggiornato per verificare le associazioni.",
  );
  await assert.rejects(
    () => createRosterSource(client(new Response("<html>")).http, {}).roster(),
    (error: unknown) => error instanceof SyntaxError,
  );
});
