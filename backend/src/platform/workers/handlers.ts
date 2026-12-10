import { handleFetch, runScheduled } from "../../app.ts";
import { composeApp } from "../../composition.ts";
import type { AssetStore } from "../../shared/application/assets.ts";
import type { BackgroundTasks } from "../../shared/application/background.ts";
import type { CoreDeps } from "../../shared/application/core-deps.ts";
import { createFetchClients } from "../../shared/application/http-client.ts";
import type { SqlDatabase } from "../../shared/application/sql.ts";
import { parseConfig } from "../../shared/config.ts";

export interface WorkerBindings {
  DB?: SqlDatabase;
  ASSETS?: AssetStore;
  [binding: string]: unknown;
}

export interface ScheduledControllerLike {
  readonly cron: string;
}

export type CoreFactory<Env> = (env: Env, ctx: BackgroundTasks) => CoreDeps;

export function coreFromBindings(env: WorkerBindings, ctx: BackgroundTasks): CoreDeps {
  return {
    config: parseConfig(env),
    db: env.DB,
    assets: env.ASSETS,
    http: createFetchClients(),
    jwks: undefined,
    background: ctx,
  };
}

export function createWorkerHandlers<Env>(core: CoreFactory<Env>) {
  return {
    async fetch(request: Request, env: Env, ctx: BackgroundTasks): Promise<Response> {
      return handleFetch(composeApp(core(env, ctx)), request);
    },
    scheduled(controller: ScheduledControllerLike, env: Env, ctx: BackgroundTasks): void {
      ctx.waitUntil((async () => runScheduled(composeApp(core(env, ctx)), controller.cron))().catch(() => {}));
    },
  };
}
