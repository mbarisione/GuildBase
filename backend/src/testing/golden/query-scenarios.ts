import { seedAccount, type SeededAccount } from "../../../../tests/support/session.mjs";
import type { LegacyEnv } from "../../bridges/legacy-env.ts";
import { createNodeSqliteDatabase } from "../../platform/node/sqlite-database.ts";
import { normalizeText } from "../normalize.ts";
import { recordingDatabase } from "../recording-database.ts";
import type { QueryCountStep } from "./golden-types.ts";

export const HOST = "https://fixture.invalid";
export const NOW = new Date("2026-12-05T20:00:00Z");

export type Handle = (request: Request, env: LegacyEnv, now: Date) => Promise<Response>;

interface Proposed {
  groups: { slot: string; proposal_id: string; revision: number }[];
}

async function fixture(handle: Handle) {
  const inner = createNodeSqliteDatabase();
  const db = recordingDatabase(inner);
  const env: LegacyEnv = {
    DB: db,
    TEST_ROSTER: { members: [{ id: "a" }, { id: "b" }] },
    TEST_CATALOG: { dungeons: [{ id: "d", party_size: 5 }] },
  };
  const users = {
    a: await seedAccount(inner, { id: "user-a", characterIds: ["a"], now: NOW }),
    b: await seedAccount(inner, { id: "user-b", characterIds: ["b"], now: NOW }),
  };
  const steps: QueryCountStep[] = [];
  const call = async (
    name: string,
    method: string,
    path: string,
    options: { user?: SeededAccount; body?: unknown; origin?: string } = {},
  ) => {
    db.queries.length = 0;
    const post = options.body !== undefined;
    const response = await handle(
      new Request(HOST + path, {
        method,
        headers: {
          ...(options.user ? options.user.headers(HOST, method) : {}),
          ...(options.origin ? { Origin: options.origin } : {}),
          ...(post ? { "Content-Type": "application/json" } : {}),
        },
        body: post ? JSON.stringify(options.body) : undefined,
      }),
      env,
      NOW,
    );
    const statements = db.queries.map(({ via, sql }) => ({ via, sql: normalizeText(sql, { timestamps: true }) }));
    steps.push({ name, status: response.status, count: statements.length, statements });
    return response.status === 204 ? null : ((await response.json()) as Proposed);
  };
  return { users, steps, call, close: () => inner.close() };
}

async function booking(handle: Handle): Promise<QueryCountStep[]> {
  const { users, steps, call, close } = await fixture(handle);
  await call("GET /agenda", "GET", "/agenda");
  const proposed = await call("POST /propose", "POST", "/propose", {
    user: users.a,
    body: { request_id: "count-propose-1", slot: "2026-12-06/21:00", dungeon_id: "d" },
  });
  const group = proposed?.groups.find((candidate) => candidate.proposal_id);
  await call("POST /reserve", "POST", "/reserve", {
    user: users.b,
    body: {
      request_id: "count-reserve-1",
      proposal_id: group?.proposal_id,
      character_id: "b",
      role: "healer",
      revision: 1,
    },
  });
  await call("GET /me", "GET", "/me", { user: users.b });
  await call("GET /proposals/:id", "GET", `/proposals/${group?.proposal_id}`, { user: users.b });
  await call("POST /completion", "POST", "/completion", {
    user: users.b,
    body: { request_id: "count-completion-1", character_id: "b", dungeon_id: "d", completed: true },
  });
  await call("POST /leave", "POST", "/leave", {
    user: users.b,
    body: { request_id: "count-leave-1", proposal_id: group?.proposal_id },
  });
  await call("POST /cancel", "POST", "/cancel", {
    user: users.a,
    body: { request_id: "count-cancel-1", slot: group?.slot, revision: group?.revision },
  });
  close();
  return steps;
}

async function rejected(handle: Handle): Promise<QueryCountStep[]> {
  const { users, steps, call, close } = await fixture(handle);
  await call("OPTIONS /agenda", "OPTIONS", "/agenda", { origin: HOST });
  await call("GET /app/service.json", "GET", "/app/service.json");
  await call("POST /reserve signed out", "POST", "/reserve", { body: { request_id: "count-signed-out-1" } });
  await call("GET /nope", "GET", "/nope", { user: users.a });
  await call("POST /nope", "POST", "/nope", { user: users.a, body: { request_id: "count-unknown-1" } });
  close();
  return steps;
}

export async function runQueryScenarios(handle: Handle): Promise<Record<string, QueryCountStep[]>> {
  return { booking: await booking(handle), rejected: await rejected(handle) };
}
