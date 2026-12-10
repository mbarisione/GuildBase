import type { ModuleRouter } from "../../../shared/application/request-context.ts";

export interface CollectionApi {
  route: ModuleRouter;
  snapshotResponse(name: string, headers?: Headers): Promise<Response | null>;
  publishedVersion(): Promise<string | null>;
  cleanup(now: Date): Promise<void>;
}
