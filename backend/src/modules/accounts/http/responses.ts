import { json } from "../../../shared/http/json.ts";
import { OAUTH_FLOW_COOKIE, OAUTH_FLOW_MAX_AGE, SESSION_COOKIE, SESSION_COOKIE_MAX_AGE } from "../domain/constants.ts";
import { serializeCookie } from "../domain/cookies.ts";
import { callbackRoute } from "../domain/oauth.ts";

const PRIVATE_HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export const reply = (data: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  json(data, status, { "Referrer-Policy": "no-referrer", ...headers });

export const clearedSessionCookie = (): string => serializeCookie(SESSION_COOKIE, "", 0);

export function redirectToAuthorization(location: string, browser: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      "Set-Cookie": serializeCookie(OAUTH_FLOW_COOKIE, browser, OAUTH_FLOW_MAX_AGE),
      ...PRIVATE_HEADERS,
    },
  });
}

export function redirectAfterCallback(
  requestUrl: string,
  outcome: string,
  session: string | null,
  destination: string | null,
): Response {
  const response = new Response(null, {
    status: 303,
    headers: { Location: new URL("/app/#" + callbackRoute(outcome, destination), requestUrl).href, ...PRIVATE_HEADERS },
  });
  response.headers.append("Set-Cookie", serializeCookie(OAUTH_FLOW_COOKIE, "", 0));
  if (session) response.headers.append("Set-Cookie", serializeCookie(SESSION_COOKIE, session, SESSION_COOKIE_MAX_AGE));
  return response;
}
