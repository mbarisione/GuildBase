/// <reference types="@cloudflare/workers-types" />
import type { SqlDatabase } from "../../shared/application/sql.ts";
import type { WorkerBindings } from "./handlers.ts";

declare const d1: D1Database;
declare const assets: Fetcher;
declare const context: ExecutionContext;

export const database: SqlDatabase = d1;
export const bindings: WorkerBindings = { DB: d1, ASSETS: assets };
export const waitUntil: (task: Promise<unknown>) => void = (task) => context.waitUntil(task);
