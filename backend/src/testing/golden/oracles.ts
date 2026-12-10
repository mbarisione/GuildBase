import fs from "node:fs";
import type { TelegramProposal } from "../../modules/telegram/application/public.ts";

export const ORACLES_DIR = new URL("./oracles/", import.meta.url);

export const loadOracle = <T>(name: string): T =>
  JSON.parse(fs.readFileSync(new URL(`${name}.json`, ORACLES_DIR), "utf8")) as T;

export type OldSource = "worker" | "account" | "auction" | "collection" | "telegram";

export interface StringsOracle {
  readonly files: Readonly<Record<OldSource, string[]>>;
}

export const oldStrings = (source: OldSource): string[] => loadOracle<StringsOracle>("strings").files[source];

export const appearsInOld = (source: OldSource, text: string): boolean =>
  oldStrings(source).some((literal) => literal.includes(text));

export type SqlOracleFile = "telegram" | "collection" | "worker" | "localDb";

/** SQL statements of the old modules, read statically (see sql-inventory.ts), in source order. */
export interface SqlOracle {
  readonly files: Readonly<Record<SqlOracleFile, string[]>>;
  /** The `sqlite_master` table names old localDB() probes, in the order it applies migrations. */
  readonly localDbMarkers: string[];
}

export interface AccountsOracle {
  readonly messages: string[];
  readonly sql: string[];
}

export interface EncodedValue {
  readonly $: "undefined" | "nan" | "infinity" | "-infinity";
}

export function encodeValue(value: unknown): unknown {
  if (value === undefined) return { $: "undefined" };
  if (typeof value === "number" && Number.isNaN(value)) return { $: "nan" };
  if (value === Infinity) return { $: "infinity" };
  if (value === -Infinity) return { $: "-infinity" };
  return value;
}

export function decodeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object" || !("$" in value)) return value;
  const tag = (value as EncodedValue).$;
  return { undefined: undefined, nan: NaN, infinity: Infinity, "-infinity": -Infinity }[tag];
}

export interface AuctionOracle {
  readonly raisedMessages: string[];
  readonly sql: string[];
  readonly market: Readonly<Record<string, unknown>>;
  readonly nowMs: number;
  readonly houses: { input: unknown; result: unknown }[];
  readonly history: { input: unknown; output: unknown }[];
  readonly quotes: { input: unknown; output: unknown }[];
}

export interface BookingOracle {
  readonly failMessages: string[];
}

export interface CollectionOracle {
  readonly messages: string[];
  readonly italianLiterals: string[];
  readonly knownPrefixes: string[];
  readonly dispatchFailed: { prefix: string; suffix: string };
  readonly identityUnverified: { prefix: string; suffix: string };
}

export interface TelegramOracle {
  readonly userFacing: string[];
  readonly roster: { members: { id: string; name: string }[] };
  readonly catalog: { dungeons: { id: string; name: string }[] };
  readonly announcements: { name: string; proposal: TelegramProposal; now: string; plain: unknown; linked: unknown }[];
  readonly statuses: { name: string; proposal: TelegramProposal; at: string; status: string }[];
}

export interface CalendarOracle {
  readonly transitions: string[];
  readonly romeStart: Readonly<Record<string, string[]>>;
  readonly slotStarts: Readonly<Record<string, string>>;
  readonly dayBounds: Readonly<Record<string, [string, string]>>;
  readonly samples: { at: string; rome: string; slot: string; day: string; cutoff?: string; expiry?: string }[];
}

const nextDate = (date: string): string =>
  new Date(Date.parse(date + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);

export function slotLabels(first: string, count = 14): string[] {
  const labels: string[] = [];
  let [date, hour] = first.split("/") as [string, string];
  while (labels.length < count) {
    labels.push(`${date}/${hour}`);
    if (hour === "21:00") hour = "23:00";
    else [date, hour] = [nextDate(date), "21:00"];
  }
  return labels;
}

export function dayDates(first: string, count = 7): string[] {
  const dates = [first];
  while (dates.length < count) dates.push(nextDate(dates.at(-1) as string));
  return dates;
}

export interface MigrationsOracle {
  readonly order: string[];
  readonly foreignKeysPragma: string;
  readonly foreignKeysEnabled: number;
  readonly schema: { type: string; name: string; sql: string }[];
  readonly bindingError: { message: string; causeIsError: boolean; bindingTableCreated: boolean };
}

export interface SealerRejection {
  readonly key: string;
  readonly accountId: string;
  readonly kind: "access" | "refresh";
  readonly value: string;
  readonly why: string;
  readonly errorName: string;
}

export interface MalformedKey {
  readonly key: string | null;
  readonly operation: "seal" | "open";
  readonly outcome: string;
}

/** A token sealed by the old `sealed()` with the initialization vector forced to `iv` (hex). */
export interface DeterministicSeal {
  readonly key: string;
  readonly iv: string;
  readonly accountId: string;
  readonly kind: "access" | "refresh";
  readonly plaintext: string;
  readonly sealed: string;
}
