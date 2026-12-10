import type Accounts from "./account.mjs";
import type Collection from "./collection.mjs";
import type Telegram from "./telegram.mjs";

type Slots = { Accounts: typeof Accounts; Telegram: typeof Telegram; Collection: typeof Collection };

declare const AccountsSlot: Slots["Accounts"];
declare const TelegramSlot: Slots["Telegram"];
declare const CollectionSlot: Slots["Collection"];
export { AccountsSlot as Accounts, TelegramSlot as Telegram, CollectionSlot as Collection };
export function provideLegacySlots(implementations: Partial<Slots>): void;
export function resetLegacySlots(): void;
