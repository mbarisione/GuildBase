import type { RequestContext } from "../../../shared/application/request-context.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { readJsonObject, type JsonBodyPolicy } from "../../../shared/http/body.ts";
import { json } from "../../../shared/http/json.ts";
import { createRouteTable, route, stripTrailingSlash } from "../../../shared/http/routes.ts";
import type { AccountActor } from "../../accounts/application/public.ts";
import { readAgenda } from "../application/agenda.ts";
import { authorize } from "../application/authorize.ts";
import { executeCommand } from "../application/execute-command.ts";
import type { BookingDeps } from "../application/ports.ts";
import { readAdminRoster, readMe, readParticipants, readProposalView } from "../application/queries.ts";
import { INVALID_REQUEST, METHOD_NOT_SUPPORTED, REQUEST_TOO_LARGE } from "../domain/messages.ts";

const MAX_BODY_CHARS = 8192;
const PROPOSAL_PATH = /^\/proposals\/([a-f0-9-]{32,36})$/;

const BODY_POLICY: JsonBodyPolicy = {
  maxChars: MAX_BODY_CHARS,
  tooLarge: new AppError(413, REQUEST_TOO_LARGE),
  invalid: new AppError(400, INVALID_REQUEST),
};

const openRoutes = (deps: BookingDeps) =>
  createRouteTable(
    [
      route("GET", "/organizer", (request) => Response.redirect(new URL("/app/#account", request.url).href, 303)),
      route("GET", "/agenda", async (_request, { now, cors }) => json(await readAgenda(deps, now), 200, cors)),
      route("POST", "/maintenance", (_request, { cors }) => json({ ok: true }, 200, cors)),
    ],
    { pathname: stripTrailingSlash },
  );

const actorRoutes = (deps: BookingDeps, actor: AccountActor) =>
  createRouteTable(
    [
      route("GET", PROPOSAL_PATH, async (_request, { now, cors }, match) =>
        json(await readProposalView(deps, actor, match?.[1] as string, now), 200, cors),
      ),
      route("GET", "/admin/participants", async (_request, { cors }) => json(await readParticipants(deps), 200, cors)),
      route("GET", "/admin/roster", async (_request, { cors }) => json(await readAdminRoster(deps), 200, cors)),
      route("GET", "/me", async (_request, { now, cors }) => json(await readMe(deps, actor, now), 200, cors)),
    ],
    { pathname: stripTrailingSlash },
  );

export function createBookingRouter(deps: BookingDeps): (request: Request, ctx: RequestContext) => Promise<Response> {
  const open = openRoutes(deps);
  return async (request, ctx) => {
    const path = stripTrailingSlash(new URL(request.url).pathname);
    const publicResponse = await open(request, ctx);
    if (publicResponse) return publicResponse;
    const actor = await authorize(deps, request, ctx.now, path.startsWith("/admin/"));
    const read = await actorRoutes(deps, actor)(request, ctx);
    if (read) return read;
    if (request.method !== "POST") throw new AppError(405, METHOD_NOT_SUPPORTED);
    const body = await readJsonObject(request, BODY_POLICY);
    await executeCommand(deps, actor, path, body, ctx.now);
    return json(await readAgenda(deps, ctx.now), 200, ctx.cors);
  };
}
