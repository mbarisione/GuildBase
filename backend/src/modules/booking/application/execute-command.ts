import type { StatementCollector } from "../../../shared/application/atomic-command.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import type { AccountActor } from "../../accounts/application/public.ts";
import { agendaDays, agendaSlots, bookingCutoff } from "../../calendar/application/public.ts";
import {
  assertCompletionFlag,
  assertEditorTimeSupplied,
  assertEnrollmentFlag,
  assertHistoricTimeUnchanged,
  assertPreflight,
  assertReservation,
  assertRole,
  assertSuggestedTime,
  derivedSlot,
  isCommandPath,
  isText,
  requiresDungeon,
  requiresFiveSeatDungeon,
  requiresSlot,
  requiresVerifiedCharacter,
  type CommandInput,
  type CommandPath,
} from "../domain/command-rules.ts";
import { textOrUndefined, uncheckedSqlValue, uncheckedString } from "../domain/request-values.ts";
import {
  AT_LEAST_ONE_VERIFIED_CHARACTER,
  COMMAND_CONFLICT,
  INVALID_DATE,
  INVALID_DEPARTURE,
  INVALID_SLOT,
  OPERATION_NOT_FOUND,
  PROPOSAL_UNAVAILABLE,
  UNKNOWN_CHARACTER,
} from "../domain/messages.ts";
import type { BookingDeps } from "./ports.ts";

type CommandBody = Record<string, unknown>;

interface CommandContext {
  readonly deps: BookingDeps;
  readonly tx: StatementCollector;
  readonly actor: AccountActor;
  readonly body: CommandInput;
  readonly now: Date;
}

async function assertKnownCharacter(deps: BookingDeps, id: unknown): Promise<void> {
  if (!isText(id) || !(await deps.publication.roster()).members.some((member) => String(member.id) === id))
    throw new AppError(400, UNKNOWN_CHARACTER);
}

async function resolveSlot(
  deps: BookingDeps,
  actor: AccountActor,
  path: string,
  parsed: CommandInput,
  now: Date,
): Promise<CommandBody> {
  const body: CommandBody = { ...parsed };
  if (body.proposal_id && path !== "/propose") {
    const proposal = await deps.telegram.readProposal(uncheckedString(body.proposal_id));
    if (!proposal || !proposal.is_current) throw new AppError(409, PROPOSAL_UNAVAILABLE);
    body.slot = proposal.slot;
  }
  if (path === "/propose" && body.date) {
    if (!agendaDays(now).some((day) => day.date === body.date)) throw new AppError(400, INVALID_DATE);
    assertSuggestedTime(body);
    body.slot = derivedSlot(await deps.sha256Hex(`${actor.id}:${String(body.request_id)}`));
  }
  return body;
}

function propose({ deps, tx, actor, body, now }: CommandContext): void {
  const { statements } = deps;
  const iso = now.toISOString();
  const day = body.date ? agendaDays(now).find((candidate) => candidate.date === body.date) : undefined;
  const slot = day ?? agendaSlots(now).find((candidate) => candidate.slot === body.slot);
  if (!slot || (!day && slot.starts_at <= iso)) throw new AppError(400, INVALID_DEPARTURE);
  statements.guardSlotUnused(tx, uncheckedSqlValue(body.slot));
  const departureDay = day?.date || String(body.slot).slice(0, 10);
  statements.guardDayCapacity(tx, departureDay, iso, bookingCutoff(now));
  statements.upsertGroup(
    tx,
    uncheckedSqlValue(body.slot),
    slot.starts_at,
    uncheckedSqlValue(body.dungeon_id),
    actor.id,
    iso,
  );
  if (day)
    statements.insertDayProposal(
      tx,
      uncheckedSqlValue(body.slot),
      day.date,
      uncheckedSqlValue(body.suggested_time || null),
      day.expires_at,
    );
  if (body.character_id) {
    statements.guardCharacterOwned(tx, actor.id, uncheckedSqlValue(body.character_id));
    assertRole(body);
    statements.insertCreatorReservation(
      tx,
      uncheckedSqlValue(body.slot),
      actor.id,
      uncheckedSqlValue(body.character_id),
      uncheckedSqlValue(body.role),
      iso,
    );
  }
}

function reserve({ deps, tx, actor, body, now }: CommandContext): void {
  const { statements } = deps;
  assertReservation(body);
  statements.guardReservable(
    tx,
    uncheckedSqlValue(body.slot),
    now.toISOString(),
    bookingCutoff(now),
    uncheckedSqlValue(body.revision),
  );
  statements.guardCharacterOwned(tx, actor.id, uncheckedSqlValue(body.character_id));
  statements.upsertReservation(
    tx,
    uncheckedSqlValue(body.slot),
    actor.id,
    uncheckedSqlValue(body.character_id),
    uncheckedSqlValue(body.role),
    uncheckedSqlValue(body.revision),
    now.toISOString(),
  );
}

function complete({ deps, tx, actor, body, now }: CommandContext): void {
  const { statements } = deps;
  const iso = now.toISOString();
  const character = uncheckedSqlValue(body.character_id);
  const dungeon = uncheckedSqlValue(body.dungeon_id);
  assertCompletionFlag(body);
  statements.guardCharacterOwned(tx, actor.id, character);
  if (body.completed === true) statements.upsertCompletion(tx, actor.id, character, dungeon, iso);
  else statements.deleteCompletion(tx, actor.id, character, dungeon);
  if (body.completed === false) statements.upsertCompletionOverride(tx, actor.id, character, dungeon, iso);
  else statements.deleteCompletionOverride(tx, actor.id, character, dungeon);
}

async function editProposal({ deps, tx, actor, body, now }: CommandContext): Promise<void> {
  const { statements } = deps;
  const slot = uncheckedSqlValue(body.slot);
  statements.guardEditRevision(tx, slot, actor.id, uncheckedSqlValue(body.revision));
  const day = await deps.repository.daySuggestedTime(slot);
  if (day) {
    assertEditorTimeSupplied(body);
    statements.guardDaySuggestedTime(tx, slot, uncheckedSqlValue(body.expected_time));
    statements.updateDaySuggestedTime(tx, uncheckedSqlValue(body.suggested_time || null), slot);
  } else assertHistoricTimeUnchanged(body);
  statements.updateGroupDungeon(tx, uncheckedSqlValue(body.dungeon_id), now.toISOString(), slot);
}

function dayProposalSettings({ deps, tx, actor, body }: CommandContext, path: string): void {
  const { statements } = deps;
  const slot = uncheckedSqlValue(body.slot);
  statements.guardDayProposalRevision(tx, slot, actor.id, uncheckedSqlValue(body.revision));
  if (path === "/enrollment") {
    assertEnrollmentFlag(body);
    statements.updateEnrollment(tx, body.closed ? 1 : 0, slot);
  } else {
    assertSuggestedTime(body);
    statements.updateDaySuggestedTime(tx, uncheckedSqlValue(body.suggested_time || null), slot);
  }
}

function cancelOrChangeDungeon({ deps, tx, actor, body, now }: CommandContext, path: string): void {
  const { statements } = deps;
  const slot = uncheckedSqlValue(body.slot);
  statements.guardCreatorRevision(tx, slot, actor.id, uncheckedSqlValue(body.revision));
  if (path === "/cancel") {
    statements.deleteGroupReservations(tx, slot);
    statements.cancelGroup(tx, now.toISOString(), slot);
  } else statements.changeGroupDungeon(tx, uncheckedSqlValue(body.dungeon_id), now.toISOString(), slot);
}

async function changeExistingProposal(context: CommandContext, path: string): Promise<void> {
  const { deps, tx, actor, body, now } = context;
  const { statements } = deps;
  statements.guardProposalOpen(tx, uncheckedSqlValue(body.slot), now.toISOString(), bookingCutoff(now));
  if (path === "/edit-proposal") await editProposal(context);
  if (path === "/enrollment" || path === "/suggested-time") dayProposalSettings(context, path);
  if (path === "/leave") {
    deps.telegram.enqueueWithdrawal(tx, actor, { slot: textOrUndefined(body.slot) }, now);
    statements.deleteReservation(tx, uncheckedSqlValue(body.slot), actor.id);
  }
  if (path === "/admin/correct")
    statements.deleteReservation(tx, uncheckedSqlValue(body.slot), uncheckedSqlValue(body.participant_id));
  if (path === "/cancel" || path === "/change-dungeon") cancelOrChangeDungeon(context, path);
}

async function buildCommand(context: CommandContext, path: CommandPath): Promise<void> {
  const { deps, tx, actor, body, now } = context;
  if (path === "/propose") propose(context);
  else if (path === "/reserve") reserve(context);
  else if (path === "/completion") complete(context);
  else await changeExistingProposal(context, path);
  deps.statements.recordAudit(
    tx,
    deps.newId(),
    actor.id,
    path,
    uncheckedSqlValue(body.slot || body.character_id),
    now.toISOString(),
  );
  deps.telegram.enqueue(tx, actor, { slot: textOrUndefined(body.slot) }, path, now);
}

export async function executeCommand(
  deps: BookingDeps,
  actor: AccountActor,
  path: string,
  parsed: CommandInput,
  now: Date,
): Promise<void> {
  if (requiresVerifiedCharacter(path)) {
    await deps.accounts.refreshOwnership(actor, now);
    if (!actor.organizer && !(await deps.accounts.owned(actor, now)).length)
      throw new AppError(403, AT_LEAST_ONE_VERIFIED_CHARACTER);
  }
  if (parsed.character_id) await deps.accounts.assertOwned(actor, uncheckedString(parsed.character_id), now);
  if (!isCommandPath(path)) throw new AppError(404, OPERATION_NOT_FOUND);
  if (requiresDungeon(path)) await deps.publication.validateDungeon(parsed.dungeon_id, requiresFiveSeatDungeon(path));
  assertPreflight(path, parsed);
  if (parsed.character_id) await assertKnownCharacter(deps, parsed.character_id);
  const body = await resolveSlot(deps, actor, path, parsed, now);
  if (requiresSlot(path) && !isText(body.slot)) throw new AppError(400, INVALID_SLOT);
  const result = await deps.command.commit({
    actorId: actor.id,
    path,
    body,
    now,
    build: (tx) => buildCommand({ deps, tx, actor, body, now }, path),
  });
  if (result.kind === "conflict") throw new AppError(409, COMMAND_CONFLICT);
}
