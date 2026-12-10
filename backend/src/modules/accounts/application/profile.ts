import { AppError } from "../../../shared/domain/app-error.ts";
import { PREFERENCES_CONFLICT, PREFERENCES_NOT_OWNED } from "../domain/messages.ts";
import { expireOwnership } from "../domain/ownership.ts";
import { parsePreferences, presentPreferences } from "../domain/preferences.ts";
import { owned } from "./ownership.ts";
import type { AccountsDeps } from "./ports.ts";
import type { AccountActor, AccountMe } from "./public.ts";

export async function me(deps: AccountsDeps, actor: AccountActor, now: Date): Promise<AccountMe> {
  const ids = await owned(deps, actor, now);
  const preferences = presentPreferences(await deps.repository.findPreferences(actor.account_id), ids);
  const ownership = expireOwnership(await deps.repository.findOwnershipStatus(actor.account_id), now);
  const conflicts = await deps.repository.proofConflicts(actor.account_id, actor.id, now.toISOString());
  return {
    id: actor.id,
    account_id: actor.account_id,
    nickname: actor.nickname,
    display_name: actor.display_name,
    subject: actor.subject,
    organizer: !!actor.organizer,
    character_ids: ids,
    csrf_token: actor.csrf_token,
    session_expires_at: actor.expires_at,
    preferences,
    ownership,
    association_conflicts: conflicts,
    bootstrap_available:
      deps.config.ORGANIZERS_ENABLED === "true" &&
      !!deps.config.ORGANIZER_KEY &&
      !(await deps.repository.isOrganizerBootstrapped()),
  };
}

export async function savePreferences(
  deps: AccountsDeps,
  actor: AccountActor,
  body: Record<string, unknown>,
  now: Date,
): Promise<AccountMe> {
  const update = parsePreferences(body);
  const allowed = await owned(deps, actor, now);
  if (update.ids.some((id) => !allowed.includes(id))) throw new AppError(403, PREFERENCES_NOT_OWNED);
  const updated = await deps.repository.updatePreferences(
    actor.account_id,
    update.version,
    update.ids,
    update.mainId,
    update.dismissed,
  );
  if (!updated) throw new AppError(409, PREFERENCES_CONFLICT);
  return me(deps, actor, now);
}
