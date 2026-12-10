import { RETENTION_MS } from "../domain/market.ts";
import type { AuctionDeps } from "./ports.ts";

export async function cleanupAuction(deps: AuctionDeps, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  await deps.repository.purgeHistoryPoints(cutoff);
  await deps.repository.purgeCache(cutoff);
}
