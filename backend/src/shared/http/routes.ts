import type { ModuleRouter, RequestContext } from "../application/request-context.ts";

export type RouteHandler = (
  request: Request,
  ctx: RequestContext,
  match: RegExpExecArray | null,
) => Response | Promise<Response>;

export interface Route {
  readonly method: string;
  readonly path: string | RegExp;
  readonly handler: RouteHandler;
}

export interface RouteTableOptions {
  readonly pathname?: (pathname: string) => string;
}

export const route = (method: string, path: string | RegExp, handler: RouteHandler): Route => ({
  method,
  path,
  handler,
});

export function createRouteTable(routes: readonly Route[], options: RouteTableOptions = {}): ModuleRouter {
  return async (request, ctx) => {
    const raw = new URL(request.url).pathname;
    const pathname = options.pathname ? options.pathname(raw) : raw;
    for (const candidate of routes) {
      if (candidate.method !== "*" && candidate.method !== request.method) continue;
      if (typeof candidate.path === "string") {
        if (candidate.path === pathname) return candidate.handler(request, ctx, null);
        continue;
      }
      const match = candidate.path.exec(pathname);
      if (match) return candidate.handler(request, ctx, match);
    }
    return null;
  };
}

export const stripTrailingSlash = (pathname: string): string => pathname.replace(/\/$/, "") || "/";
