import type Accounts from "./account.mjs";
import type Collection from "./collection.mjs";
import type Telegram from "./telegram.mjs";

export type AccountsSlot = Pick<
  typeof Accounts,
  "route" | "session" | "authorize" | "csrf" | "owned" | "assertOwned" | "refreshOwnership" | "cleanup" | "me"
>;
export type TelegramSlot = Pick<
  typeof Telegram,
  "configured" | "enqueue" | "enqueueWithdrawal" | "readProposal" | "status" | "drain" | "cleanup"
>;
export type CollectionSlot = Pick<typeof Collection, "route" | "snapshotResponse" | "publishedVersion" | "cleanup">;

export interface Slots {
  Accounts: AccountsSlot;
  Telegram: TelegramSlot;
  Collection: CollectionSlot;
}

declare const AccountsRegistry: AccountsSlot;
declare const TelegramRegistry: TelegramSlot;
declare const CollectionRegistry: CollectionSlot;
export { AccountsRegistry as Accounts, TelegramRegistry as Telegram, CollectionRegistry as Collection };
export function provideLegacySlots(implementations: { [Name in keyof Slots]?: Slots[Name] | null }): void;
export function resetLegacySlots(): void;
