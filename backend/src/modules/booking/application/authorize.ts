import { AppError } from "../../../shared/domain/app-error.ts";
import type { AccountActor } from "../../accounts/application/public.ts";
import { ORIGIN_MISMATCH, SIGN_IN_REQUIRED } from "../../../shared/domain/messages.ts";
import { BOOKING_ORGANIZER_REQUIRED } from "../domain/messages.ts";
import type { BookingDeps } from "./ports.ts";

export async function authorize(
  deps: Pick<BookingDeps, "accounts">,
  request: Request,
  now: Date,
  admin: boolean,
): Promise<AccountActor> {
  const account = await deps.accounts.session(request, now);
  if (!account) throw new AppError(401, SIGN_IN_REQUIRED);
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) throw new AppError(403, ORIGIN_MISMATCH);
  if (admin && !account.organizer) throw new AppError(403, BOOKING_ORGANIZER_REQUIRED);
  if (request.method !== "GET") deps.accounts.csrf(request, account);
  return account;
}
