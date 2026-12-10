import { FAILED_RETRY_MS, ICON_TTL_MS, MARKET } from "./market.ts";

export interface Checked {
  readonly checked_at: string;
  readonly failed: number;
}

export function isFresh(entry: Checked | null | undefined, now: Date): boolean {
  return (
    !!entry && now.getTime() - Date.parse(entry.checked_at) < (entry.failed === 1 ? FAILED_RETRY_MS : MARKET.fresh_ms)
  );
}

export function isIconExpired(entry: Checked, now: Date): boolean {
  return now.getTime() - Date.parse(entry.checked_at) > (entry.failed === 1 ? FAILED_RETRY_MS : ICON_TTL_MS);
}
