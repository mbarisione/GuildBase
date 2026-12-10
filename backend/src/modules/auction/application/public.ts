import type { ModuleRouter } from "../../../shared/application/request-context.ts";

export interface AuctionApi {
  route: ModuleRouter;
  cleanup(now: Date): Promise<void>;
}
