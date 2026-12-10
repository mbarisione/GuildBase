import type { SqlDatabase, SqlValue } from "../../../shared/application/sql.ts";
import type { ControlRow, DrainReadiness, QueueJob, TelegramRepository } from "../application/ports.ts";
import type { TelegramProposal } from "../application/public.ts";

const DB_NOW = "(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const WORK = `(paused=2 OR EXISTS(SELECT 1 FROM telegram_outbox WHERE state='pending' AND next_at<=${DB_NOW}) OR EXISTS(SELECT 1 FROM telegram_outbox WHERE state='sending') OR EXISTS(SELECT 1 FROM telegram_vacancies v JOIN telegram_outbox o ON o.proposal_id=v.parent_id WHERE v.state='sending' OR (v.state='pending' AND v.next_at<=${DB_NOW} AND (v.obsolete=1 OR o.state IN ('synced','suppressed')))))`;
const LEASE = `EXISTS(SELECT 1 FROM telegram_control WHERE id=1 AND lease_token=? AND lease_until>${DB_NOW})`;

type ProposalRow = Omit<TelegramProposal, "proposal_id" | "participants"> & { people: string };

export function createTelegramRepository(db: SqlDatabase): TelegramRepository {
  return {
    retireCurrentInstance(sink, slot) {
      sink.mutate("UPDATE proposal_instances SET is_current=0 WHERE slot=? AND is_current=1 AND $ONCE", [
        slot as SqlValue,
      ]);
    },
    createInstance(sink, { id, slot, now }) {
      sink.mutate(
        `INSERT INTO proposal_instances SELECT CASE WHEN EXISTS(SELECT 1 FROM day_proposals d WHERE d.slot=g.slot) THEN g.slot ELSE ? END,g.slot,g.starts_at,g.dungeon_id,g.creator_id,g.revision,g.cancelled,1,?,? FROM groups g WHERE g.slot=? AND NOT EXISTS(SELECT 1 FROM proposal_instances p WHERE p.slot=g.slot AND p.is_current=1) AND $ONCE`,
        [id, now, now, slot as SqlValue],
      );
    },
    refreshInstance(sink, slot, now) {
      sink.mutate(
        `UPDATE proposal_instances SET dungeon_id=(SELECT dungeon_id FROM groups WHERE slot=proposal_instances.slot),revision=(SELECT revision FROM groups WHERE slot=proposal_instances.slot),cancelled=(SELECT cancelled FROM groups WHERE slot=proposal_instances.slot),updated_at=? WHERE slot=? AND is_current=1 AND $ONCE`,
        [now, slot as SqlValue],
      );
    },
    queueAnnouncement(sink, { slot, state, now }) {
      sink.mutate(
        `INSERT INTO telegram_outbox(proposal_id,state,updated_at) SELECT id,?,? FROM proposal_instances WHERE slot=? AND is_current=1 AND $ONCE ON CONFLICT(proposal_id) DO UPDATE SET version=telegram_outbox.version+1,state=CASE WHEN telegram_outbox.state IN ('ambiguous','blocked','sending','suppressed') THEN telegram_outbox.state ELSE excluded.state END,updated_at=excluded.updated_at`,
        [state, now, slot as SqlValue],
      );
    },
    retireVacancies(sink, slot, participantId) {
      sink.mutate(
        `UPDATE telegram_vacancies SET obsolete=1 WHERE parent_id IN(SELECT id FROM proposal_instances WHERE slot=?) AND seat IN(SELECT seat FROM reservations WHERE slot=? AND participant_id=?) AND $ONCE`,
        [slot as SqlValue, slot as SqlValue, participantId],
      );
    },
    queueVacancy(sink, { id, slot, participantId, state, now }) {
      sink.mutate(
        `INSERT INTO telegram_vacancies(proposal_id,parent_id,seat,state,updated_at)
    SELECT ?,p.id,r.seat,?,? FROM reservations r JOIN groups g ON g.slot=r.slot JOIN proposal_instances p ON p.slot=g.slot AND p.is_current=1
    WHERE r.slot=? AND r.participant_id=? AND g.cancelled=0 AND $ONCE`,
        [id, state, now, slot as SqlValue, participantId],
      );
    },
    async readProposal(id) {
      const row = await db
        .prepare(
          `SELECT p.*,d.departure_day,d.suggested_time,d.enrollment_closed,d.expires_at,COALESCE((SELECT json_group_array(json_object('participant_id',r.participant_id,'nickname',n.nickname,'character_id',r.character_id,'role',s.role,'confirmed_revision',r.confirmed_revision)) FROM reservations r JOIN participants n ON n.id=r.participant_id JOIN seats s ON s.seat=r.seat WHERE r.slot=p.slot AND p.is_current=1),'[]') AS people FROM proposal_instances p LEFT JOIN day_proposals d ON d.slot=p.slot WHERE p.id=?`,
        )
        .bind(id)
        .first<ProposalRow>();
      if (!row) return null;
      const { people, ...p } = row;
      return { ...p, proposal_id: p.id, participants: JSON.parse(people) };
    },
    readiness() {
      return db
        .prepare(
          `SELECT ${WORK} AS has_work,(paused IN (0,2) AND next_at<=${DB_NOW} AND lease_until<=${DB_NOW}) AS ready FROM telegram_control WHERE id=1`,
        )
        .first<DrainReadiness>();
    },
    acquireLease(token) {
      return db
        .prepare(
          `UPDATE telegram_control SET lease_token=?,lease_until=${DB_NOW}+120000 WHERE id=1 AND lease_until<=${DB_NOW} AND next_at<=${DB_NOW} AND paused IN (0,2) AND ${WORK} RETURNING *`,
        )
        .bind(token)
        .first<ControlRow>();
    },
    async classifyInterrupted(queue, token) {
      await db
        .prepare(
          `UPDATE ${queue} SET state=CASE WHEN message_id IS NULL THEN 'ambiguous' ELSE 'pending' END,last_error='interrupted_delivery' WHERE state='sending' AND ${LEASE}`,
        )
        .bind(token)
        .run();
    },
    nextAnnouncement(token) {
      return db
        .prepare(
          `SELECT * FROM telegram_outbox WHERE state='pending' AND next_at<=${DB_NOW} AND ${LEASE} ORDER BY updated_at,proposal_id LIMIT 1`,
        )
        .bind(token)
        .first<QueueJob>();
    },
    nextVacancy(token) {
      return db
        .prepare(
          `SELECT v.* FROM telegram_vacancies v JOIN telegram_outbox o ON o.proposal_id=v.parent_id WHERE v.state='pending' AND v.next_at<=${DB_NOW} AND (v.obsolete=1 OR o.state IN ('synced','suppressed')) AND ${LEASE} ORDER BY v.rowid LIMIT 1`,
        )
        .bind(token)
        .first<QueueJob>();
    },
    async suppress(queue, job, token) {
      const result = await db
        .prepare(
          `UPDATE ${queue} SET state='suppressed',delivered_version=version WHERE proposal_id=? AND version=? AND state='pending' AND message_id IS NULL AND ${LEASE}`,
        )
        .bind(job.proposal_id, job.version, token)
        .run();
      return result.meta.changes === 1;
    },
    async claim(queue, { job, chatId, botId, revision, token }) {
      const result = await db
        .prepare(
          `UPDATE ${queue} SET state='sending',chat_id=?,bot_id=?,attempts=attempts+1 WHERE proposal_id=? AND version=? AND state='pending' AND message_id IS ? AND delivered_version=? AND ${LEASE}${queue === "telegram_vacancies" ? ` AND obsolete=0 AND EXISTS(SELECT 1 FROM proposal_instances p JOIN groups g ON g.slot=p.slot LEFT JOIN day_proposals d ON d.slot=g.slot JOIN telegram_outbox o ON o.proposal_id=p.id WHERE p.id=${queue}.parent_id AND p.is_current=1 AND g.cancelled=0 AND g.revision=${Number(revision)} AND COALESCE(d.enrollment_closed,0)=0 AND o.state='synced' AND o.version=o.delivered_version AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.slot=g.slot AND r.seat=${queue}.seat) AND ${DB_NOW}<ROUND((julianday(COALESCE(d.expires_at,datetime(g.starts_at,'+1 hour')))-2440587.5)*86400000))` : ""}`,
        )
        .bind(chatId, botId, job.proposal_id, job.version, job.message_id, job.delivered_version, token)
        .run();
      return result.meta.changes === 1;
    },
    async acknowledge(queue, { job, messageId, token }) {
      const result = await db
        .prepare(
          `UPDATE ${queue} SET message_id=?,delivered_version=?,state=CASE WHEN version=? THEN 'synced' ELSE 'pending' END,last_error=NULL,attempts=0,next_at=${DB_NOW}+3200 WHERE proposal_id=? AND version>=? AND state='sending' AND message_id IS ? AND delivered_version=? AND ${LEASE}`,
        )
        .bind(
          messageId,
          job.version,
          job.version,
          job.proposal_id,
          job.version,
          job.message_id,
          job.delivered_version,
          token,
        )
        .run();
      return result.meta.changes === 1;
    },
    async storeConfiguration(hash, botId, token) {
      const result = await db
        .prepare(
          `UPDATE telegram_control SET config_hash=?,bot_id=?,paused=CASE WHEN paused=2 THEN 0 ELSE paused END WHERE id=1 AND ${LEASE}`,
        )
        .bind(hash, botId as SqlValue, token)
        .run();
      return result.meta.changes === 1;
    },
    async failControl(paused, delayMs, token) {
      const result = await db
        .prepare(
          `UPDATE telegram_control SET paused=?,next_at=MAX(next_at,${DB_NOW}+?) WHERE id=1 AND paused=2 AND ${LEASE}`,
        )
        .bind(paused, delayMs, token)
        .run();
      return result.meta.changes === 1;
    },
    async delayQueue(delayMs, token) {
      const result = await db
        .prepare(`UPDATE telegram_control SET next_at=MAX(next_at,${DB_NOW}+?) WHERE id=1 AND ${LEASE}`)
        .bind(delayMs, token)
        .run();
      return result.meta.changes === 1;
    },
    recordFailure(queue, { job, attempted, state, delayMs, refund, diagnostic, token }) {
      return db
        .prepare(
          `UPDATE ${queue} SET state=CASE WHEN version=? OR ?='ambiguous' THEN ? ELSE 'pending' END,next_at=CASE WHEN version=? THEN ${DB_NOW}+? ELSE 0 END,attempts=CASE WHEN version=? THEN MAX(0,attempts-?) ELSE 0 END,last_error=? WHERE proposal_id=? AND version${attempted ? ">=" : "="}? AND state=? AND message_id IS ? AND delivered_version=? AND ${LEASE} RETURNING state,version`,
        )
        .bind(
          job.version,
          state,
          state,
          job.version,
          delayMs,
          job.version,
          refund,
          diagnostic,
          job.proposal_id,
          job.version,
          attempted ? "sending" : "pending",
          job.message_id,
          job.delivered_version,
          token,
        )
        .first<{ state: string; version: number }>();
    },
    async pauseResumed(token) {
      const result = await db
        .prepare(`UPDATE telegram_control SET paused=1 WHERE id=1 AND paused=2 AND ${LEASE}`)
        .bind(token)
        .run();
      return result.meta.changes === 1;
    },
    async pauseBlocked(queue, { job, diagnostic, token }) {
      const result = await db
        .prepare(
          `UPDATE telegram_control SET paused=1 WHERE id=1 AND ${LEASE} AND EXISTS(SELECT 1 FROM ${queue} WHERE proposal_id=? AND version=? AND state='blocked' AND last_error=?)`,
        )
        .bind(token, job.proposal_id, job.version, diagnostic)
        .run();
      return result.meta.changes === 1;
    },
    async releaseLease(token) {
      await db
        .prepare(
          `UPDATE telegram_control SET lease_until=0,lease_token=NULL,next_at=MAX(next_at,${DB_NOW}+3200) WHERE id=1 AND ${LEASE}`,
        )
        .bind(token)
        .run();
    },
    async deleteExpired(cutoff) {
      await db.prepare("DELETE FROM proposal_instances WHERE starts_at<?").bind(cutoff).run();
    },
  };
}
