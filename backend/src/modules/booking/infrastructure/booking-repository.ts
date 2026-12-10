import type { SqlDatabase } from "../../../shared/application/sql.ts";
import type {
  AssociationRow,
  BookingRepository,
  CompletionOverrideRow,
  CompletionRow,
  GroupRow,
  ParticipantRow,
  ReservationRow,
} from "../application/ports.ts";

export function createBookingRepository(db: SqlDatabase): BookingRepository {
  return {
    async agendaRows() {
      const groups = (
        await db
          .prepare(
            "SELECT g.slot,g.starts_at,g.dungeon_id,g.creator_id,g.revision,g.cancelled,g.updated_at,p.id AS proposal_id,d.departure_day,d.suggested_time,d.enrollment_closed,d.expires_at FROM groups g LEFT JOIN day_proposals d ON d.slot=g.slot LEFT JOIN proposal_instances p ON p.slot=g.slot AND p.is_current=1 ORDER BY g.starts_at",
          )
          .all<GroupRow>()
      ).results;
      const reservations = (
        await db
          .prepare(
            "SELECT r.slot,r.participant_id,p.nickname,r.character_id,s.role,r.seat,r.confirmed_revision FROM reservations r JOIN participants p ON p.id=r.participant_id JOIN seats s ON s.seat=r.seat ORDER BY r.slot,r.seat",
          )
          .all<ReservationRow>()
      ).results;
      const completions = (
        await db
          .prepare(
            "SELECT c.character_id,c.dungeon_id,c.confirmed_at,c.participant_id,p.nickname FROM completions c JOIN participants p ON p.id=c.participant_id",
          )
          .all<CompletionRow>()
      ).results;
      const overrides = (
        await db
          .prepare("SELECT character_id,dungeon_id,updated_at FROM completion_overrides")
          .all<CompletionOverrideRow>()
      ).results;
      const hidden = (
        await db
          .prepare(
            "SELECT c.character_id FROM participant_characters c JOIN accounts a ON a.participant_id=c.participant_id JOIN account_preferences p ON p.account_id=a.id WHERE a.disabled_at IS NULL AND p.main_id IS NOT NULL AND p.main_id<>c.character_id AND EXISTS (SELECT 1 FROM participant_characters selected WHERE selected.participant_id=a.participant_id AND selected.character_id=p.main_id)",
          )
          .all<{ character_id: string }>()
      ).results;
      return {
        groups,
        reservations,
        completions,
        overrides,
        hiddenCharacterIds: hidden.map((row) => row.character_id),
      };
    },

    async participantDirectory() {
      const participants = (
        await db.prepare("SELECT id,nickname,created_at FROM participants ORDER BY nickname").all<ParticipantRow>()
      ).results;
      const associations = (
        await db.prepare("SELECT participant_id,character_id FROM participant_characters").all<AssociationRow>()
      ).results;
      return { participants, associations };
    },

    daySuggestedTime: (slot) =>
      db.prepare("SELECT suggested_time FROM day_proposals WHERE slot=?").bind(slot).first<{
        suggested_time: string | null;
      }>(),
  };
}
