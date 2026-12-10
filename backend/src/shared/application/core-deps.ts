import type { Config } from "../config.ts";
import type { AssetStore } from "./assets.ts";
import type { BackgroundTasks } from "./background.ts";
import type { HttpClients } from "./http-client.ts";
import type { JwksSource } from "./jwks.ts";
import type { SqlDatabase } from "./sql.ts";

export interface CoreDeps {
  readonly config: Config;
  readonly db: SqlDatabase | undefined;
  readonly assets: AssetStore | undefined;
  readonly http: HttpClients;
  readonly jwks: JwksSource | undefined;
  readonly background: BackgroundTasks | undefined;
}
