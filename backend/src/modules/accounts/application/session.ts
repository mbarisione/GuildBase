import { AppError } from "../../../shared/domain/app-error.ts";
import { SESSION_COOKIE } from "../domain/constants.ts";
import { isHexToken, parseCookies } from "../domain/cookies.ts";
import { SIGN_IN_REQUIRED } from "../../../shared/domain/messages.ts";
import { CSRF_REJECTED, ORGANIZER_REQUIRED } from "../domain/messages.ts";
import type { AccountsDeps, SessionRow } from "./ports.ts";
import type { AccountActor } from "./public.ts";

const isEnabled = (row: SessionRow): row is SessionRow & { disabled_at: null } => !row.disabled_at;

export async function session(deps: AccountsDeps, request: Request, now: Date): Promise<AccountActor | null> {
  const raw = parseCookies(request.headers.get("Cookie"))[SESSION_COOKIE];
  if (!isHexToken(raw)) return null;
  const row = await deps.repository.findSession(await deps.crypto.sha256(raw), now.toISOString());
  if (!row || !isEnabled(row)) return null;
  return {
    ...row,
    organizer: deps.config.ORGANIZERS_ENABLED === "true" && !!row.organizer,
    session_id: row.id,
    id: row.participant_id,
  };
}

export function csrf(request: Request, actor: AccountActor): void {
  if (
    request.headers.get("Origin") !== new URL(request.url).origin ||
    request.headers.get("X-GuildBase-CSRF") !== actor.csrf_token
  )
    throw new AppError(403, CSRF_REJECTED);
}

export async function authorize(deps: AccountsDeps, request: Request, now: Date, admin = false): Promise<AccountActor> {
  const actor = await session(deps, request, now);
  if (!actor) throw new AppError(401, SIGN_IN_REQUIRED);
  if (admin && !actor.organizer) throw new AppError(403, ORGANIZER_REQUIRED);
  if (request.method !== "GET") csrf(request, actor);
  return actor;
}
