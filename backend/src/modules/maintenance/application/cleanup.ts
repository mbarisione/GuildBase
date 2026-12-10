import { DAY_MS } from "../../../shared/domain/constants.ts";
import type { AccountsApi } from "../../accounts/application/public.ts";
import type { AuctionApi } from "../../auction/application/public.ts";
import type { CollectionApi } from "../../collection/application/public.ts";
import type { TelegramApi } from "../../telegram/application/public.ts";

export const RETENTION_DAYS = 30;

export interface MaintenanceRepository {
  deleteExpired(cutoff: string): Promise<void>;
}

export interface MaintenanceDeps {
  readonly repository: MaintenanceRepository;
  readonly accounts: Pick<AccountsApi, "cleanup">;
  readonly collection: Pick<CollectionApi, "cleanup">;
  readonly auction: Pick<AuctionApi, "cleanup">;
  readonly telegram: Pick<TelegramApi, "cleanup">;
}

export async function cleanup(deps: MaintenanceDeps, now: Date): Promise<void> {
  await deps.repository.deleteExpired(new Date(now.getTime() - RETENTION_DAYS * DAY_MS).toISOString());
  await deps.accounts.cleanup(now);
  await deps.collection.cleanup(now);
  await deps.auction.cleanup(now);
  await deps.telegram.cleanup(now);
}
