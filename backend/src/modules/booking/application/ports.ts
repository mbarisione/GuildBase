import type { AtomicCommand, StatementCollector } from "../../../shared/application/atomic-command.ts";
import type { SqlValue } from "../../../shared/application/sql.ts";
import type { AccountsApi } from "../../accounts/application/public.ts";
import type { PublicationApi } from "../../publication/application/public.ts";
import type { TelegramApi } from "../../telegram/application/public.ts";

export interface GroupRow {
  slot: string;
  starts_at: string;
  dungeon_id: string;
  creator_id: string;
  revision: number;
  cancelled: number;
  updated_at: string;
  proposal_id: string | null;
  departure_day: string | null;
  suggested_time: string | null;
  enrollment_closed: number | null;
  expires_at: string | null;
}

export interface ReservationRow {
  slot: string;
  participant_id: string;
  nickname: string;
  character_id: string;
  role: string;
  seat: number;
  confirmed_revision: number;
}

export interface CompletionRow {
  character_id: string;
  dungeon_id: string;
  confirmed_at: string;
  participant_id: string;
  nickname: string;
}

export interface CompletionOverrideRow {
  character_id: string;
  dungeon_id: string;
  updated_at: string;
}

export interface AgendaRows {
  groups: GroupRow[];
  reservations: ReservationRow[];
  completions: CompletionRow[];
  overrides: CompletionOverrideRow[];
  hiddenCharacterIds: string[];
}

export interface ParticipantRow {
  id: string;
  nickname: string;
  created_at: string;
}

export interface AssociationRow {
  participant_id: string;
  character_id: string;
}

export interface ParticipantDirectory {
  participants: ParticipantRow[];
  associations: AssociationRow[];
}

export interface BookingRepository {
  agendaRows(): Promise<AgendaRows>;
  participantDirectory(): Promise<ParticipantDirectory>;
  daySuggestedTime(slot: SqlValue): Promise<{ suggested_time: string | null } | null>;
}

export interface BookingStatements {
  guardSlotUnused(tx: StatementCollector, slot: SqlValue): void;
  guardDayCapacity(tx: StatementCollector, departureDay: SqlValue, now: string, cutoff: string): void;
  upsertGroup(
    tx: StatementCollector,
    slot: SqlValue,
    startsAt: string,
    dungeonId: SqlValue,
    creatorId: string,
    now: string,
  ): void;
  insertDayProposal(
    tx: StatementCollector,
    slot: SqlValue,
    departureDay: string,
    suggestedTime: SqlValue,
    expiresAt: string,
  ): void;
  guardCharacterOwned(tx: StatementCollector, participantId: string, characterId: SqlValue): void;
  insertCreatorReservation(
    tx: StatementCollector,
    slot: SqlValue,
    participantId: string,
    characterId: SqlValue,
    role: SqlValue,
    now: string,
  ): void;
  guardReservable(tx: StatementCollector, slot: SqlValue, now: string, cutoff: string, revision: SqlValue): void;
  upsertReservation(
    tx: StatementCollector,
    slot: SqlValue,
    participantId: string,
    characterId: SqlValue,
    role: SqlValue,
    revision: SqlValue,
    now: string,
  ): void;
  upsertCompletion(
    tx: StatementCollector,
    participantId: string,
    characterId: SqlValue,
    dungeonId: SqlValue,
    now: string,
  ): void;
  deleteCompletion(tx: StatementCollector, participantId: string, characterId: SqlValue, dungeonId: SqlValue): void;
  upsertCompletionOverride(
    tx: StatementCollector,
    participantId: string,
    characterId: SqlValue,
    dungeonId: SqlValue,
    now: string,
  ): void;
  deleteCompletionOverride(
    tx: StatementCollector,
    participantId: string,
    characterId: SqlValue,
    dungeonId: SqlValue,
  ): void;
  guardProposalOpen(tx: StatementCollector, slot: SqlValue, now: string, cutoff: string): void;
  guardEditRevision(tx: StatementCollector, slot: SqlValue, creatorId: string, revision: SqlValue): void;
  guardDaySuggestedTime(tx: StatementCollector, slot: SqlValue, expectedTime: SqlValue): void;
  updateDaySuggestedTime(tx: StatementCollector, suggestedTime: SqlValue, slot: SqlValue): void;
  updateGroupDungeon(tx: StatementCollector, dungeonId: SqlValue, now: string, slot: SqlValue): void;
  guardDayProposalRevision(tx: StatementCollector, slot: SqlValue, creatorId: string, revision: SqlValue): void;
  updateEnrollment(tx: StatementCollector, closed: 0 | 1, slot: SqlValue): void;
  deleteReservation(tx: StatementCollector, slot: SqlValue, participantId: SqlValue): void;
  guardCreatorRevision(tx: StatementCollector, slot: SqlValue, creatorId: string, revision: SqlValue): void;
  deleteGroupReservations(tx: StatementCollector, slot: SqlValue): void;
  cancelGroup(tx: StatementCollector, now: string, slot: SqlValue): void;
  changeGroupDungeon(tx: StatementCollector, dungeonId: SqlValue, now: string, slot: SqlValue): void;
  recordAudit(tx: StatementCollector, id: string, actorId: string, path: string, target: SqlValue, now: string): void;
}

export interface BookingDeps {
  readonly accounts: AccountsApi;
  readonly publication: PublicationApi;
  readonly telegram: TelegramApi;
  readonly repository: BookingRepository;
  readonly statements: BookingStatements;
  readonly command: AtomicCommand;
  readonly sha256Hex: (value: string) => Promise<string>;
  readonly newId: () => string;
}

export const requestValue = (value: unknown): SqlValue => value as SqlValue;
