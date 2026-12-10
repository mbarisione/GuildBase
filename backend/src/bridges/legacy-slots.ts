import { provideLegacySlots, resetLegacySlots } from "../../legacy-registry.mjs";

export type LegacySlotProvider = Parameters<typeof provideLegacySlots>[0];

export const LEGACY_SLOT_PROVIDERS: readonly LegacySlotProvider[] = [];

export function installLegacySlots(providers: readonly LegacySlotProvider[] = LEGACY_SLOT_PROVIDERS): void {
  resetLegacySlots();
  for (const slots of providers) provideLegacySlots(slots);
}
