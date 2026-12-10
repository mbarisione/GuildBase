import assert from "node:assert/strict";
import { test } from "node:test";
import { parseConfig } from "../../../shared/config.ts";
import { sha256Hex } from "../../../shared/infrastructure/web-crypto.ts";
import type { CollectionRepository } from "./ports.ts";
import { cleanup, publishedVersion, snapshotResponse } from "./snapshots.ts";

function setup(bindings: Record<string, unknown>, rows: Record<string, string> = {}, observedAt: string | null = null) {
  const calls: string[] = [];
  const repository = {
    snapshot: async (name: string) => {
      calls.push(`snapshot:${name}`);
      return rows[name] ?? null;
    },
    current: async () => {
      calls.push("current");
      return observedAt === null ? null : { observed_at: observedAt };
    },
    cleanup: async (cutoff: string) => {
      calls.push(`cleanup:${cutoff}`);
    },
  } as unknown as CollectionRepository;
  return { deps: { config: parseConfig(bindings), repository, sha256Hex }, calls };
}

const COLLECTING = { COLLECTION_ENABLED: "true", GUILDBASE_ENV: "test" };

test("snapshots are served only when collection is enabled in the test environment for a collected name", async () => {
  for (const bindings of [
    {},
    { COLLECTION_ENABLED: "true" },
    { GUILDBASE_ENV: "test" },
    { ...COLLECTING, COLLECTION_ENABLED: "yes" },
  ]) {
    const { deps, calls } = setup(bindings, { "site.json": "{}" });
    assert.equal(await snapshotResponse(deps, "site.json"), null);
    assert.deepEqual(calls, []);
  }
  const { deps, calls } = setup(COLLECTING, { "site.json": "{}" });
  for (const name of ["players.json", "dungeons.json", "craftables.XYZ.json", "site.json.bak"])
    assert.equal(await snapshotResponse(deps, name), null, name);
  assert.deepEqual(calls, []);
  assert.equal(await snapshotResponse(deps, "dashboard.json"), null);
  assert.deepEqual(calls, ["snapshot:dashboard.json"]);
});

test("a stored snapshot carries a SHA-256 ETag and honours If-None-Match", async () => {
  const body = '{"members":[]}';
  const { deps } = setup(COLLECTING, { "site.json": body, "craftables.0123456789ab.json": "{}" });
  const response = await snapshotResponse(deps, "site.json", new Headers());
  assert.equal(response?.status, 200);
  assert.equal(response?.headers.get("Content-Type"), "application/json; charset=utf-8");
  const etag = `"${await sha256Hex(body)}"`;
  assert.equal(response?.headers.get("ETag"), etag);
  assert.equal(await response?.text(), body);
  const unchanged = await snapshotResponse(deps, "site.json", new Headers({ "If-None-Match": etag }));
  assert.equal(unchanged?.status, 304);
  assert.equal(await unchanged?.text(), "");
  assert.equal((await snapshotResponse(deps, "site.json", new Headers({ "If-None-Match": '"other"' })))?.status, 200);
  assert.equal((await snapshotResponse(deps, "craftables.0123456789ab.json"))?.status, 200);
});

test("the published version is the last observation outside the test environment only", async () => {
  assert.equal(
    await publishedVersion(setup({ COLLECTION_ENABLED: "true" }, {}, "2026-12-05T19:00:00Z").deps),
    "2026-12-05T19:00:00Z",
  );
  assert.equal(await publishedVersion(setup({ COLLECTION_ENABLED: "true" }, {}, null).deps), null);
  assert.equal(await publishedVersion(setup({ COLLECTION_ENABLED: "true" }, {}, "").deps), null);
  const skipped = [{}, COLLECTING];
  for (const bindings of skipped) {
    const { deps, calls } = setup(bindings, {}, "2026-12-05T19:00:00Z");
    assert.equal(await publishedVersion(deps), null);
    assert.deepEqual(calls, []);
  }
});

test("cleanup keeps thirty days and does nothing while collection is disabled", async () => {
  const now = new Date("2026-12-31T00:00:00Z");
  const enabled = setup({ COLLECTION_ENABLED: "true" });
  await cleanup(enabled.deps, now);
  assert.deepEqual(enabled.calls, ["cleanup:2026-12-01T00:00:00.000Z"]);
  const disabled = setup({});
  await cleanup(disabled.deps, now);
  assert.deepEqual(disabled.calls, []);
});
