import { seedAccount, type SeededAccount } from "../../../../tests/support/session.mjs";
import type { LegacyEnv } from "../../bridges/legacy-env.ts";
import { createNodeSqliteDatabase } from "../../platform/node/sqlite-database.ts";
import type { SqlDatabase } from "../../shared/application/sql.ts";
import { normalizeText } from "../normalize.ts";
import { recordingDatabase } from "../recording-database.ts";
import type { QueryCountStep } from "./golden-types.ts";

export const HOST = "https://fixture.invalid";
export const NOW = new Date("2026-12-05T20:00:00Z");

export type Handle = (request: Request, env: LegacyEnv, now: Date) => Promise<Response>;
export type Scenario = (handle: Handle) => Promise<QueryCountStep[]>;
export type ScenarioSet = Readonly<Record<string, Scenario>>;

export interface ScenarioUser {
  readonly characters: readonly string[];
  readonly organizer?: boolean;
}

export interface FixtureOptions {
  readonly env?:
    | Readonly<Record<string, unknown>>
    | ((inner: SqlDatabase) => Readonly<Record<string, unknown>> | Promise<Readonly<Record<string, unknown>>>);
  readonly users?: Readonly<Record<string, ScenarioUser>>;
}

export interface CallOptions {
  readonly user?: SeededAccount;
  readonly body?: unknown;
  readonly raw?: string;
  readonly origin?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly now?: Date;
}

const DEFAULT_USERS: Readonly<Record<string, ScenarioUser>> = { a: { characters: ["a"] }, b: { characters: ["b"] } };

export async function fixture(handle: Handle, options: FixtureOptions = {}) {
  const inner = createNodeSqliteDatabase();
  const db = recordingDatabase(inner);
  const extra = typeof options.env === "function" ? await options.env(inner) : (options.env ?? {});
  const env: LegacyEnv = {
    DB: db,
    TEST_ROSTER: { members: [{ id: "a" }, { id: "b" }] },
    TEST_CATALOG: { dungeons: [{ id: "d", party_size: 5 }] },
    ...extra,
  };
  const users: Record<string, SeededAccount> = {};
  for (const [key, user] of Object.entries(options.users ?? DEFAULT_USERS))
    users[key] = await seedAccount(inner, {
      id: "user-" + key,
      characterIds: [...user.characters],
      now: NOW,
      organizer: user.organizer ?? false,
    });
  const steps: QueryCountStep[] = [];
  const call = async (name: string, method: string, path: string, callOptions: CallOptions = {}) => {
    db.queries.length = 0;
    const payload = callOptions.raw ?? (callOptions.body === undefined ? undefined : JSON.stringify(callOptions.body));
    const response = await handle(
      new Request(HOST + path, {
        method,
        headers: {
          ...(callOptions.user ? callOptions.user.headers(HOST, method) : {}),
          ...(callOptions.origin ? { Origin: callOptions.origin } : {}),
          ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
          ...callOptions.headers,
        },
        body: payload,
      }),
      env,
      callOptions.now ?? NOW,
    );
    const statements = db.queries.map(({ via, sql }) => ({ via, sql: normalizeText(sql, { timestamps: true }) }));
    steps.push({ name, status: response.status, count: statements.length, statements });
    return response;
  };
  return { env, inner, users, steps, call, close: () => inner.close() };
}

export type Fixture = Awaited<ReturnType<typeof fixture>>;

export async function runQueryScenarios(
  handle: Handle,
  scenarios: ScenarioSet,
): Promise<Record<string, QueryCountStep[]>> {
  const recorded: Record<string, QueryCountStep[]> = {};
  for (const [name, scenario] of Object.entries(scenarios)) recorded[name] = await scenario(handle);
  return recorded;
}
