import { cleanup } from "../../../../worker.mjs";
import { toLegacyEnv } from "../../../bridges/legacy-env.ts";
import type { CoreDeps } from "../../../shared/application/core-deps.ts";
import type { MaintenanceApi } from "../application/public.ts";

export function createMaintenanceBridge(core: CoreDeps): MaintenanceApi {
  const env = toLegacyEnv(core);
  return { cleanup: (now) => cleanup(env, now) };
}
