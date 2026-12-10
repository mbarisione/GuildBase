import { provideLegacySlots, resetLegacySlots } from "../../legacy-registry.mjs";
import { accountsLegacySlot } from "../modules/accounts/module.ts";
import { collectionLegacySlot } from "../modules/collection/module.ts";
import { telegramLegacySlot } from "../modules/telegram/module.ts";

export type LegacySlotProvider = Parameters<typeof provideLegacySlots>[0];

export const LEGACY_SLOT_PROVIDERS: readonly LegacySlotProvider[] = [
  { Accounts: accountsLegacySlot, Telegram: telegramLegacySlot, Collection: collectionLegacySlot },
];

export function installLegacySlots(providers: readonly LegacySlotProvider[] = LEGACY_SLOT_PROVIDERS): void {
  resetLegacySlots();
  for (const slots of providers) provideLegacySlots(slots);
}
