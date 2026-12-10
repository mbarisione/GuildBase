import type { ModuleRouter } from "../../../shared/application/request-context.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { createRouteTable, route } from "../../../shared/http/routes.ts";
import {
  bootstrapOrganizer,
  changeRole,
  linkLegacyParticipant,
  listAccounts,
  logout,
  logoutEverywhere,
  revokeSessions,
} from "../application/administration.ts";
import type { AccountsDeps } from "../application/ports.ts";
import { me, savePreferences } from "../application/profile.ts";
import { authorize, session } from "../application/session.ts";
import type { AccountActor } from "../application/public.ts";
import { METHOD_NOT_SUPPORTED, ORIGIN_MISMATCH } from "../../../shared/domain/messages.ts";
import { ACCOUNT_OPERATION_NOT_FOUND, ORGANIZERS_DISABLED } from "./messages.ts";
import { readAccountBody } from "./requests.ts";
import { clearedSessionCookie, reply } from "./responses.ts";
import { callback, entry, login, showStatus } from "./sign-in-routes.ts";

type AccountCommand = (actor: AccountActor, body: Record<string, unknown>, now: Date) => Promise<Response>;

export function createAccountsRouter(deps: AccountsDeps): ModuleRouter {
  const authRoutes = createRouteTable([
    route("GET", "/auth/status", () => showStatus(deps)),
    route("GET", "/auth/login", (request, ctx) => login(deps, request, ctx.now)),
    route("GET", "/auth/entry", (request, ctx) => entry(deps, request, ctx.now)),
    route("GET", "/auth/battlenet/callback", (request, ctx) => callback(deps, request, ctx.now)),
  ]);

  const commands = new Map<string, AccountCommand>([
    ["/account/preferences", async (actor, body, now) => reply(await savePreferences(deps, actor, body, now))],
    [
      "/account/bootstrap-organizer",
      async (actor, body, now) => {
        await bootstrapOrganizer(deps, actor, body, now);
        return reply({ ok: true });
      },
    ],
    [
      "/account/link-legacy",
      async (actor, body, now) => {
        await linkLegacyParticipant(deps, actor, body, now);
        return reply({ ok: true });
      },
    ],
    [
      "/account/admin/roles",
      async (_actor, body) => {
        await changeRole(deps, body);
        return reply({ ok: true });
      },
    ],
    [
      "/account/admin/revoke-sessions",
      async (_actor, body) => {
        await revokeSessions(deps, body);
        return reply({ ok: true });
      },
    ],
  ]);

  return async (request, ctx) => {
    const exact = await authRoutes(request, ctx);
    if (exact) return exact;
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/account/") && path !== "/auth/logout") return null;
    const origin = request.headers.get("Origin");
    if (origin && origin !== new URL(request.url).origin) throw new AppError(403, ORIGIN_MISMATCH);
    if (
      (path.startsWith("/account/admin/") || path === "/account/bootstrap-organizer") &&
      deps.config.ORGANIZERS_ENABLED !== "true"
    )
      throw new AppError(403, ORGANIZERS_DISABLED);
    const { now } = ctx;
    if (path === "/account/session" && request.method === "GET") {
      const current = await session(deps, request, now);
      return reply(current ? { authenticated: true, ...(await me(deps, current, now)) } : { authenticated: false });
    }
    const actor = await authorize(deps, request, now, path.startsWith("/account/admin/"));
    if (path === "/account/me" && request.method === "GET") return reply(await me(deps, actor, now));
    if (path === "/account/admin/accounts" && request.method === "GET")
      return reply({ accounts: await listAccounts(deps) });
    if (request.method !== "POST") throw new AppError(405, METHOD_NOT_SUPPORTED);
    if (path === "/auth/logout" || path === "/account/logout-all") {
      await (path === "/auth/logout" ? logout(deps, actor) : logoutEverywhere(deps, actor));
      return reply({ ok: true }, 200, { "Set-Cookie": clearedSessionCookie() });
    }
    const body = await readAccountBody(request);
    const command = commands.get(path);
    if (!command) throw new AppError(404, ACCOUNT_OPERATION_NOT_FOUND);
    return command(actor, body, now);
  };
}
