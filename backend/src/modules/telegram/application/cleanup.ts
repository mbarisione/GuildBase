import { DAY_MS } from "../../../shared/domain/constants.ts";
import type { TelegramDeps } from "./deps.ts";

const RETENTION_DAYS = 30;

export async function cleanup(deps: TelegramDeps, now: Date): Promise<void> {
  await deps.repository.deleteExpired(new Date(now.getTime() - RETENTION_DAYS * DAY_MS).toISOString());
}
