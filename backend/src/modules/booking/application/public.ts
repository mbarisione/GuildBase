import type { RequestContext } from "../../../shared/application/request-context.ts";

export interface BookingApi {
  route(request: Request, ctx: RequestContext): Promise<Response>;
}
