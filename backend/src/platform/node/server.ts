import type { Server } from "node:http";
import { serve, type Http2Bindings, type HttpBindings } from "@hono/node-server";
import { handleFetch, runScheduled } from "../../app.ts";
import { composeApp } from "../../composition.ts";
import type { CoreDeps } from "../../shared/application/core-deps.ts";
import { createFetchClients } from "../../shared/application/http-client.ts";
import type { SqlDatabase } from "../../shared/application/sql.ts";
import { parseConfig } from "../../shared/config.ts";
import { createFilesystemAssetStore } from "./assets.ts";
import { createBackgroundRunner } from "./background.ts";
import { rewriteRequest } from "./request-headers.ts";
import { startScheduler } from "./scheduler.ts";
import { createNodeSqliteDatabase } from "./sqlite-database.ts";
import type { NodeSettings } from "./settings.ts";
import fs from "node:fs";

export interface RunningServer {
  readonly port: number;
  readonly database: SqlDatabase;
  close(): Promise<void>;
}

const HEALTH_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

async function health(db: SqlDatabase): Promise<Response> {
  try {
    await db.prepare("SELECT 1 AS ok").first();
    return new Response('{"ok":true}', { status: 200, headers: HEALTH_HEADERS });
  } catch {
    return new Response('{"ok":false}', { status: 503, headers: HEALTH_HEADERS });
  }
}

export async function startServer(settings: NodeSettings): Promise<RunningServer> {
  fs.mkdirSync(settings.dataDir, { recursive: true });
  const sqlite = createNodeSqliteDatabase(settings.databaseFile, { migrations: { dir: settings.migrationsDir } });
  const background = createBackgroundRunner();
  const config = parseConfig(settings.bindings);
  const assets = createFilesystemAssetStore(settings.assetsDir);
  const coreDeps = (): CoreDeps => ({
    config,
    db: sqlite,
    assets,
    http: createFetchClients(),
    jwks: undefined,
    background,
  });
  const publicOrigin = config.PUBLIC_ORIGIN;

  const handler = async (incoming: Request, bindings: HttpBindings | Http2Bindings): Promise<Response> => {
    if (new URL(incoming.url).pathname === "/healthz" && incoming.method === "GET") return health(sqlite);
    const request = rewriteRequest(incoming, {
      publicOrigin,
      trustedClientIpHeader: config.TRUSTED_CLIENT_IP_HEADER,
      remoteAddress: bindings.incoming.socket.remoteAddress,
    });
    return handleFetch(composeApp(coreDeps()), request);
  };

  const scheduler = startScheduler({
    background,
    run: async (cron) => {
      try {
        await runScheduled(composeApp(coreDeps()), cron);
      } catch {
        // scheduled work never takes the process down
      }
    },
  });

  const server = await new Promise<Server>((resolve, reject) => {
    const created = serve(
      { fetch: handler, hostname: settings.host, port: settings.port, overrideGlobalObjects: false },
      () => resolve(created as Server),
    );
    created.once("error", reject);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : settings.port;

  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      scheduler.stop();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
      });
      await background.drain();
      sqlite.close();
    })());

  return { port, database: sqlite, close };
}
