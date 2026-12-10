import { AppError } from "../../../shared/domain/app-error.ts";
import { ROLE_INVALID } from "../../../shared/domain/messages.ts";
import {
  HISTORIC_TIME_FIXED,
  INVALID_COMPLETION,
  INVALID_EDIT_REVISION,
  INVALID_ENROLLMENT,
  INVALID_RESERVATION,
  INVALID_SAVED_TIME,
  INVALID_SUGGESTED_TIME,
  REOPEN_EDITOR,
  RESERVE_DOES_NOT_EDIT,
} from "./messages.ts";

export type CommandInput = Readonly<Record<string, unknown>>;

export const COMMAND_PATHS = [
  "/propose",
  "/reserve",
  "/leave",
  "/cancel",
  "/change-dungeon",
  "/edit-proposal",
  "/enrollment",
  "/suggested-time",
  "/completion",
  "/admin/correct",
] as const;

export type CommandPath = (typeof COMMAND_PATHS)[number];

const ROLES: readonly unknown[] = ["tank", "healer", "dps"];
const OWNERSHIP_REFRESH_PATHS: readonly string[] = ["/propose", "/change-dungeon", "/edit-proposal"];
const DUNGEON_PATHS: readonly string[] = ["/propose", "/change-dungeon", "/edit-proposal", "/completion"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isText = (value: unknown, max = 100): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

export const isRole = (value: unknown): boolean => ROLES.includes(value);

export const isTime = (value: unknown): boolean => TIME.test(String(value));

export const isCommandPath = (path: string): path is CommandPath => (COMMAND_PATHS as readonly string[]).includes(path);

export const requiresVerifiedCharacter = (path: string): boolean => OWNERSHIP_REFRESH_PATHS.includes(path);

export const requiresDungeon = (path: string): boolean => DUNGEON_PATHS.includes(path);

export const requiresFiveSeatDungeon = (path: string): boolean => path !== "/completion";

export const requiresSlot = (path: string): boolean => path !== "/completion";

export function assertPreflight(path: string, body: CommandInput): void {
  if (path === "/edit-proposal" && (!Number.isInteger(body.revision) || (body.revision as number) < 1))
    throw new AppError(400, INVALID_EDIT_REVISION);
  if (path === "/edit-proposal" && body.expected_time != null && !isTime(body.expected_time))
    throw new AppError(400, INVALID_SAVED_TIME);
  if (path === "/reserve" && (Object.hasOwn(body, "dungeon_id") || Object.hasOwn(body, "suggested_time")))
    throw new AppError(400, RESERVE_DOES_NOT_EDIT);
  if (path === "/edit-proposal" && body.suggested_time != null && !isTime(body.suggested_time))
    throw new AppError(400, INVALID_SUGGESTED_TIME);
}

export function assertReservation(body: CommandInput): void {
  if (!isText(body.character_id) || !isRole(body.role) || !Number.isInteger(body.revision))
    throw new AppError(400, INVALID_RESERVATION);
}

export function assertRole(body: CommandInput): void {
  if (!isRole(body.role)) throw new AppError(400, ROLE_INVALID);
}

export function assertCompletionFlag(body: CommandInput): void {
  if (body.completed !== null && typeof body.completed !== "boolean") throw new AppError(400, INVALID_COMPLETION);
}

export function assertEnrollmentFlag(body: CommandInput): void {
  if (typeof body.closed !== "boolean") throw new AppError(400, INVALID_ENROLLMENT);
}

export function assertSuggestedTime(body: CommandInput): void {
  if (body.suggested_time != null && !isTime(body.suggested_time)) throw new AppError(400, INVALID_SUGGESTED_TIME);
}

export function assertEditorTimeSupplied(body: CommandInput): void {
  if (!Object.hasOwn(body, "expected_time")) throw new AppError(400, REOPEN_EDITOR);
}

export function assertHistoricTimeUnchanged(body: CommandInput): void {
  if (body.suggested_time != null) throw new AppError(400, HISTORIC_TIME_FIXED);
}

export function derivedSlot(digest: string): string {
  return [
    digest.slice(0, 8),
    digest.slice(8, 12),
    digest.slice(12, 16),
    digest.slice(16, 20),
    digest.slice(20, 32),
  ].join("-");
}
