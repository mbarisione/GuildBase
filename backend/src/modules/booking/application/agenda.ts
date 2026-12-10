import { agendaDays, agendaSlots, type AgendaDay, type AgendaSlot } from "../../calendar/application/public.ts";
import type {
  AgendaRows,
  BookingDeps,
  CompletionOverrideRow,
  CompletionRow,
  GroupRow,
  ReservationRow,
} from "./ports.ts";

export interface Agenda {
  hidden_character_ids: string[];
  server_time: string;
  timezone: string;
  retention_days: number;
  slots: AgendaSlot[];
  days: AgendaDay[];
  groups: (GroupRow & { participants: ReservationRow[] })[];
  manual_completions: CompletionRow[];
  completion_overrides: CompletionOverrideRow[];
}

export function buildAgenda(rows: AgendaRows, now: Date): Agenda {
  return {
    hidden_character_ids: rows.hiddenCharacterIds,
    server_time: now.toISOString(),
    timezone: "Europe/Rome",
    retention_days: 30,
    slots: agendaSlots(now),
    days: agendaDays(now),
    groups: rows.groups.map((group) => ({
      ...group,
      participants: rows.reservations.filter((reservation) => reservation.slot === group.slot),
    })),
    manual_completions: rows.completions,
    completion_overrides: rows.overrides,
  };
}

export async function readAgenda(deps: Pick<BookingDeps, "repository">, now: Date): Promise<Agenda> {
  return buildAgenda(await deps.repository.agendaRows(), now);
}
