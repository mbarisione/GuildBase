import { OAUTH_FLOW_COOKIE, SESSION_COOKIE } from "../domain/constants.ts";
import { parseCookies } from "../domain/cookies.ts";
import { authorizeUrl, entryRoute, isBattleNetConfigured, proposalDestination } from "../domain/oauth.ts";
import type { AccountsDeps } from "../application/ports.ts";
import { completeLogin, startLogin } from "../application/sign-in.ts";
import { session } from "../application/session.ts";
import { LOGIN_NOT_CONFIGURED, LOGIN_RATE_LIMITED } from "./messages.ts";
import { redirectAfterCallback, redirectToAuthorization, reply } from "./responses.ts";

export const showStatus = (deps: AccountsDeps): Response =>
  reply({ configured: isBattleNetConfigured(deps.config), account_app: "/app/", login: "/auth/login" });

export async function login(deps: AccountsDeps, request: Request, now: Date): Promise<Response> {
  const result = await startLogin(
    deps,
    { clientAddress: request.headers.get("CF-Connecting-IP"), destination: proposalDestination(request.url) },
    now,
  );
  if (result.kind === "unconfigured") return reply({ error: LOGIN_NOT_CONFIGURED }, 503);
  if (result.kind === "rate_limited") return reply({ error: LOGIN_RATE_LIMITED }, 429);
  return redirectToAuthorization(
    authorizeUrl(deps.config.BLIZZARD_CLIENT_ID, new URL("/auth/battlenet/callback", request.url).href, result.state),
    result.browser,
  );
}

export async function entry(deps: AccountsDeps, request: Request, now: Date): Promise<Response> {
  if (!(await session(deps, request, now))) return login(deps, request, now);
  return Response.redirect(new URL("/app/#" + entryRoute(proposalDestination(request.url)), request.url).href, 303);
}

export async function callback(deps: AccountsDeps, request: Request, now: Date): Promise<Response> {
  const url = new URL(request.url);
  const cookies = parseCookies(request.headers.get("Cookie"));
  const result = await completeLogin(
    deps,
    {
      state: url.searchParams.get("state"),
      browser: cookies[OAUTH_FLOW_COOKIE],
      denied: !!url.searchParams.get("error"),
      code: url.searchParams.get("code"),
      redirectUri: new URL("/auth/battlenet/callback", request.url).href,
      previousSession: cookies[SESSION_COOKIE],
    },
    now,
  );
  return redirectAfterCallback(request.url, result.outcome, result.session, result.destination);
}
