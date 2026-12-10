import AccountsDefault from "./account.mjs";
import CollectionDefault from "./collection.mjs";
import TelegramDefault from "./telegram.mjs";
const slots = { Accounts: null, Telegram: null, Collection: null };
const defaults = {
  Accounts: () => AccountsDefault,
  Telegram: () => TelegramDefault,
  Collection: () => CollectionDefault,
};
const slot = (name) => new Proxy({}, { get: (_target, key) => (slots[name] ?? defaults[name]())[key] });
export const Accounts = slot("Accounts");
export const Telegram = slot("Telegram");
export const Collection = slot("Collection");
export function provideLegacySlots(implementations) {
  for (const name of Object.keys(slots)) if (implementations[name]) slots[name] = implementations[name];
}
export function resetLegacySlots() {
  for (const name of Object.keys(slots)) slots[name] = null;
}
