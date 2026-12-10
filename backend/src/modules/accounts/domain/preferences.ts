import { AppError } from "../../../shared/domain/app-error.ts";
import { MAX_PREFERENCE_IDS } from "./constants.ts";
import { PREFERENCES_INVALID } from "./messages.ts";

export interface PreferencesUpdate {
  readonly ids: string[];
  readonly mainId: string | null;
  readonly dismissed: boolean;
  readonly version: number;
}

export function parsePreferences(body: Record<string, unknown>): PreferencesUpdate {
  const invalid = () => new AppError(400, PREFERENCES_INVALID);
  if (!Array.isArray(body.ids)) throw invalid();
  const ids: unknown[] = [...new Set<unknown>(body.ids)];
  if (
    ids.length > MAX_PREFERENCE_IDS ||
    ids.some((id) => typeof id !== "string") ||
    !Number.isInteger(body.version) ||
    typeof body.dismissed !== "boolean" ||
    (body.mainId !== null && body.mainId !== undefined && !ids.includes(body.mainId))
  )
    throw invalid();
  return {
    ids: ids as string[],
    mainId: (body.mainId as string | null | undefined) || null,
    dismissed: body.dismissed,
    version: body.version as number,
  };
}

export interface StoredPreferences {
  readonly selected_ids: string;
  readonly main_id: string | null;
  readonly dismissed: number;
  readonly version: number;
}

export function presentPreferences(
  stored: StoredPreferences | null,
  owned: readonly string[],
): { ids: string[]; mainId: string | null; dismissed: boolean; version: number } {
  const selected = (JSON.parse(stored?.selected_ids || "[]") as string[]).filter((id) => owned.includes(id));
  return {
    ids: selected,
    mainId: selected.includes(stored?.main_id as string) ? (stored?.main_id as string) : null,
    dismissed: !!stored?.dismissed,
    version: stored?.version || 0,
  };
}
