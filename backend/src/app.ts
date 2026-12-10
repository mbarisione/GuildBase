import type { AppDeps } from "./deps.ts";
import type { RequestContext } from "./shared/application/request-context.ts";
import { AppError } from "./shared/domain/app-error.ts";
import { DATABASE_NOT_CONFIGURED, ORIGIN_NOT_ALLOWED } from "./shared/domain/messages.ts";
import { decideOrigin, parseAllowedOrigins } from "./shared/http/cors.ts";
import { mainErrorResponse } from "./shared/http/errors.ts";

export const TELEGRAM_DRAIN_CRON = "* * * * *";

export interface AppRequestOptions {
  readonly now: Date;
}

export type App = (request: Request, options: AppRequestOptions) => Promise<Response>;

export function createApp(deps: AppDeps): App {
  const { apis } = deps;
  const allowedOrigins = parseAllowedOrigins(deps.config.ALLOWED_ORIGINS);
  return async (request, { now }) => {
    const { cors, rejected } = decideOrigin(request, allowedOrigins);
    const ctx: RequestContext = { now, cors };
    try {
      if (rejected) throw new AppError(403, ORIGIN_NOT_ALLOWED);
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      const publication = await apis.publication.route(request, ctx);
      if (publication) return publication;
      if (!deps.db) throw new AppError(503, DATABASE_NOT_CONFIGURED);
      const collection = await apis.collection.route(request, ctx);
      if (collection) return collection;
      await apis.maintenance.cleanup(now);
      const accounts = await apis.accounts.route(request, ctx);
      if (accounts) return accounts;
      const auction = await apis.auction.route(request, ctx);
      if (auction) return auction;
      return await apis.booking.route(request, ctx);
    } catch (error) {
      return mainErrorResponse(error, cors);
    }
  };
}

export async function handleFetch(deps: AppDeps, request: Request, now: Date = new Date()): Promise<Response> {
  const response = await createApp(deps)(request, { now });
  if (deps.background && response.ok && request.method === "POST" && deps.apis.telegram.configured())
    deps.background.waitUntil(deps.apis.telegram.drain().catch(() => {}));
  return response;
}

export async function runScheduled(deps: AppDeps, cron: string): Promise<void> {
  try {
    if (cron === TELEGRAM_DRAIN_CRON) await deps.apis.telegram.drain();
    else await deps.apis.maintenance.cleanup(new Date());
  } catch {
    return;
  }
}
