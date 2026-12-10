import { composeApp } from "../composition.ts";
import type { AppDeps } from "../deps.ts";
import type { AssetStore } from "../shared/application/assets.ts";
import type { BackgroundTasks } from "../shared/application/background.ts";
import type { CoreDeps } from "../shared/application/core-deps.ts";
import {
  createFetchClients,
  type HttpCaller,
  type HttpClient,
  type HttpClients,
  type HttpRequestInit,
} from "../shared/application/http-client.ts";
import type { JsonWebKeyData, JwksSource } from "../shared/application/jwks.ts";
import type { SqlDatabase } from "../shared/application/sql.ts";
import { parseConfig } from "../shared/config.ts";

export interface FakeHttpCall {
  readonly caller: HttpCaller;
  readonly url: string;
  readonly init: HttpRequestInit | undefined;
}

export interface FakeHttp {
  readonly clients: HttpClients;
  readonly calls: FakeHttpCall[];
}

const CALLERS: readonly HttpCaller[] = ["battlenet", "game", "collection", "auction", "telegram", "accountsRoster"];

export function createFakeHttp(handlers: Partial<Record<HttpCaller, HttpClient>> = {}): FakeHttp {
  const calls: FakeHttpCall[] = [];
  const client = (caller: HttpCaller): HttpClient => {
    const handler = handlers[caller];
    return async (url, init) => {
      calls.push({ caller, url, init });
      if (!handler) throw new Error(`Unexpected ${caller} request to ${url}`);
      return handler(url, init);
    };
  };
  const clients = Object.fromEntries(CALLERS.map((caller) => [caller, client(caller)])) as HttpClients;
  return { clients, calls };
}

export interface FakeBackground extends BackgroundTasks {
  readonly tasks: Promise<unknown>[];
  settled(): Promise<void>;
}

export function createFakeBackground(): FakeBackground {
  const tasks: Promise<unknown>[] = [];
  return {
    tasks,
    waitUntil: (task) => {
      tasks.push(task);
    },
    settled: async () => {
      await Promise.allSettled(tasks);
    },
  };
}

export const fixedJwks = (keys: readonly JsonWebKeyData[]): JwksSource => ({ keys: async () => keys });

export interface TestDepsOptions {
  readonly bindings?: Readonly<Record<string, unknown>>;
  readonly db?: SqlDatabase;
  readonly assets?: AssetStore;
  readonly http?: Partial<Record<HttpCaller, HttpClient>>;
  readonly jwks?: JwksSource;
  readonly background?: BackgroundTasks | false;
}

export interface TestDeps {
  readonly deps: AppDeps;
  readonly core: CoreDeps;
  readonly http: FakeHttp;
  readonly background: FakeBackground | BackgroundTasks | undefined;
}

export function createTestDeps(options: TestDepsOptions = {}): TestDeps {
  const http = createFakeHttp(options.http);
  const background = options.background === false ? undefined : (options.background ?? createFakeBackground());
  const core: CoreDeps = {
    config: parseConfig(options.bindings ?? {}),
    db: options.db,
    assets: options.assets,
    http: createFetchClients(http.clients),
    jwks: options.jwks,
    background,
  };
  return { deps: composeApp(core), core, http, background };
}
