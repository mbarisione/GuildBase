import type { BookingStatements } from "../application/ports.ts";

const RESERVATION_UPSERT =
  "INSERT INTO reservations(slot,participant_id,character_id,seat,confirmed_revision,updated_at)\n" +
  "    SELECT ?,?,?,(SELECT s.seat FROM seats s WHERE s.role=? AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.slot=? AND r.seat=s.seat AND r.participant_id<>?) ORDER BY s.seat LIMIT 1),?,? WHERE $ONCE\n" +
  "    ON CONFLICT(slot,participant_id) DO UPDATE SET character_id=excluded.character_id,seat=excluded.seat,confirmed_revision=excluded.confirmed_revision,updated_at=excluded.updated_at";

export function createBookingStatements(): BookingStatements {
  return {
    guardSlotUnused: (tx, slot) => tx.guard("NOT EXISTS (SELECT 1 FROM groups WHERE slot=? AND cancelled=0)", [slot]),

    guardDayCapacity: (tx, departureDay, now, cutoff) =>
      tx.guard(
        `(SELECT COUNT(*) FROM groups g LEFT JOIN day_proposals d ON d.slot=g.slot WHERE g.cancelled=0 AND COALESCE(d.departure_day,substr(g.slot,1,10))=? AND ((d.slot IS NOT NULL AND d.expires_at>?) OR (d.slot IS NULL AND g.starts_at>?)))<3`,
        [departureDay, now, cutoff],
      ),

    upsertGroup: (tx, slot, startsAt, dungeonId, creatorId, now) =>
      tx.mutate(
        `INSERT INTO groups(slot,starts_at,dungeon_id,creator_id,revision,cancelled,updated_at) SELECT ?,?,?,?,1,0,? WHERE $ONCE ON CONFLICT(slot) DO UPDATE SET dungeon_id=excluded.dungeon_id,creator_id=excluded.creator_id,revision=groups.revision+1,cancelled=0,updated_at=excluded.updated_at`,
        [slot, startsAt, dungeonId, creatorId, now],
      ),

    insertDayProposal: (tx, slot, departureDay, suggestedTime, expiresAt) =>
      tx.mutate("INSERT INTO day_proposals(slot,departure_day,suggested_time,expires_at) SELECT ?,?,?,? WHERE $ONCE", [
        slot,
        departureDay,
        suggestedTime,
        expiresAt,
      ]),

    guardCharacterOwned: (tx, participantId, characterId) =>
      tx.guard("EXISTS (SELECT 1 FROM participant_characters WHERE participant_id=? AND character_id=?)", [
        participantId,
        characterId,
      ]),

    insertCreatorReservation: (tx, slot, participantId, characterId, role, now) =>
      tx.mutate(
        `INSERT INTO reservations(slot,participant_id,character_id,seat,confirmed_revision,updated_at) SELECT ?,?,?,(SELECT MIN(seat) FROM seats WHERE role=?),(SELECT revision FROM groups WHERE slot=?),? WHERE $ONCE`,
        [slot, participantId, characterId, role, slot, now],
      ),

    guardReservable: (tx, slot, now, cutoff, revision) =>
      tx.guard(
        "EXISTS (SELECT 1 FROM groups g LEFT JOIN day_proposals d ON d.slot=g.slot WHERE g.slot=? AND g.cancelled=0 AND COALESCE(d.enrollment_closed,0)=0 AND COALESCE(d.expires_at,'9999')>? AND (d.slot IS NOT NULL OR g.starts_at>?) AND g.revision=?)",
        [slot, now, cutoff, revision],
      ),

    upsertReservation: (tx, slot, participantId, characterId, role, revision, now) =>
      tx.mutate(RESERVATION_UPSERT, [slot, participantId, characterId, role, slot, participantId, revision, now]),

    upsertCompletion: (tx, participantId, characterId, dungeonId, now) =>
      tx.mutate(
        `INSERT INTO completions SELECT ?,?,?,? WHERE $ONCE ON CONFLICT(character_id,dungeon_id) DO UPDATE SET confirmed_at=excluded.confirmed_at,participant_id=excluded.participant_id`,
        [participantId, characterId, dungeonId, now],
      ),

    deleteCompletion: (tx, participantId, characterId, dungeonId) =>
      tx.mutate("DELETE FROM completions WHERE participant_id=? AND character_id=? AND dungeon_id=? AND $ONCE", [
        participantId,
        characterId,
        dungeonId,
      ]),

    upsertCompletionOverride: (tx, participantId, characterId, dungeonId, now) =>
      tx.mutate(
        `INSERT INTO completion_overrides SELECT ?,?,?,? WHERE $ONCE ON CONFLICT(character_id,dungeon_id) DO UPDATE SET participant_id=excluded.participant_id,updated_at=excluded.updated_at`,
        [participantId, characterId, dungeonId, now],
      ),

    deleteCompletionOverride: (tx, participantId, characterId, dungeonId) =>
      tx.mutate(
        "DELETE FROM completion_overrides WHERE participant_id=? AND character_id=? AND dungeon_id=? AND $ONCE",
        [participantId, characterId, dungeonId],
      ),

    guardProposalOpen: (tx, slot, now, cutoff) =>
      tx.guard(
        "EXISTS (SELECT 1 FROM groups g LEFT JOIN day_proposals d ON d.slot=g.slot WHERE g.slot=? AND g.cancelled=0 AND ((d.slot IS NOT NULL AND d.expires_at>?) OR (d.slot IS NULL AND g.starts_at>?)))",
        [slot, now, cutoff],
      ),

    // SQL must stay byte-identical to the golden: "EXISTS(" here and "EXISTS (" in guardCreatorRevision differ on purpose.
    guardEditRevision: (tx, slot, creatorId, revision) =>
      tx.guard("EXISTS(SELECT 1 FROM groups WHERE slot=? AND creator_id=? AND revision=?)", [
        slot,
        creatorId,
        revision,
      ]),

    guardDaySuggestedTime: (tx, slot, expectedTime) =>
      tx.guard("EXISTS(SELECT 1 FROM day_proposals WHERE slot=? AND suggested_time IS ?)", [slot, expectedTime]),

    updateDaySuggestedTime: (tx, suggestedTime, slot) =>
      tx.mutate("UPDATE day_proposals SET suggested_time=? WHERE slot=? AND $ONCE", [suggestedTime, slot]),

    updateGroupDungeon: (tx, dungeonId, now, slot) =>
      tx.mutate(
        "UPDATE groups SET revision=revision+CASE WHEN dungeon_id<>? THEN 1 ELSE 0 END,dungeon_id=?,updated_at=? WHERE slot=? AND $ONCE",
        [dungeonId, dungeonId, now, slot],
      ),

    guardDayProposalRevision: (tx, slot, creatorId, revision) =>
      tx.guard(
        "EXISTS(SELECT 1 FROM groups g JOIN day_proposals d ON d.slot=g.slot WHERE g.slot=? AND g.creator_id=? AND g.revision=?)",
        [slot, creatorId, revision],
      ),

    updateEnrollment: (tx, closed, slot) =>
      tx.mutate("UPDATE day_proposals SET enrollment_closed=? WHERE slot=? AND $ONCE", [closed, slot]),

    deleteReservation: (tx, slot, participantId) =>
      tx.mutate("DELETE FROM reservations WHERE slot=? AND participant_id=? AND $ONCE", [slot, participantId]),

    // SQL must stay byte-identical to the golden: "EXISTS (" here and "EXISTS(" in guardEditRevision differ on purpose.
    guardCreatorRevision: (tx, slot, creatorId, revision) =>
      tx.guard("EXISTS (SELECT 1 FROM groups WHERE slot=? AND creator_id=? AND revision=?)", [
        slot,
        creatorId,
        revision,
      ]),

    deleteGroupReservations: (tx, slot) => tx.mutate("DELETE FROM reservations WHERE slot=? AND $ONCE", [slot]),

    cancelGroup: (tx, now, slot) =>
      tx.mutate("UPDATE groups SET cancelled=1,revision=revision+1,updated_at=? WHERE slot=? AND $ONCE", [now, slot]),

    changeGroupDungeon: (tx, dungeonId, now, slot) =>
      tx.mutate(
        "UPDATE groups SET dungeon_id=?,revision=revision+1,updated_at=? WHERE slot=? AND dungeon_id<>? AND $ONCE",
        [dungeonId, now, slot, dungeonId],
      ),

    recordAudit: (tx, id, actorId, path, target, now) =>
      tx.mutate("INSERT INTO audit SELECT ?,?,?,?,? WHERE $ONCE", [id, actorId, path, target, now]),
  };
}
