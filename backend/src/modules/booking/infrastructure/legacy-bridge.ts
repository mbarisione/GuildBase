import { bookingRoute } from "../../../../worker.mjs";
import { toLegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { BookingApi } from "../application/public.ts";

export function createBookingBridge(core: CoreDeps): BookingApi {
  const env = toLegacyEnv(core);
  return { route: (request, ctx) => bookingRoute(request, env, ctx.now, ctx.cors) };
}
