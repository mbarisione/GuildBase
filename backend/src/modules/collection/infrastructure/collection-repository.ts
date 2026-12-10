import type { SqlDatabase, SqlStatement, SqlValue } from "../../../shared/application/sql.ts";
import type { CollectionRepository, FinishCommit } from "../application/ports.ts";
import type { CollectionJobRow } from "../domain/job.ts";
import { CONFIRMATION_FAILED, LEASE_EXPIRED, RUN_FAILED } from "../domain/messages.ts";
import { OBSERVED_KEY, PROBE_KEY_PREFIX, RESULT_KEY_PREFIX, SNAPSHOT_KEY_PREFIX } from "../domain/snapshot.ts";

// LEASE_EXPIRED and CONFIRMATION_FAILED are inlined between SQL quotes and must never contain a quote.
const CLOCK = "(CAST(strftime('%s','now') AS INTEGER)*1000)";
const ACTIVE = "state IN ('queued','running')";
const LEASE_MS = 2_100_000;
const CLAIMED_LEASE_MS = 1_800_000;
const PROBE_GATE_MS = 30_000;
const PROBE_RETENTION_MS = 86_400_000;

interface ValueRow {
  readonly value_json: string;
}

const requireDatabase = (db: SqlDatabase | undefined): SqlDatabase => {
  if (!db) throw new Error("DB binding is not configured");
  return db;
};

export function createCollectionRepository(database: SqlDatabase | undefined): CollectionRepository {
  const prepare = (sql: string, ...values: SqlValue[]): SqlStatement => {
    const statement = requireDatabase(database).prepare(sql);
    return values.length ? statement.bind(...values) : statement;
  };
  const current = () => prepare("SELECT * FROM collection_job WHERE id=1").first<CollectionJobRow>();

  return {
    current,

    async expire() {
      await prepare(
        `UPDATE collection_job SET state='failed',error='${LEASE_EXPIRED}' WHERE id=1 AND ${ACTIVE} AND lease_until<=${CLOCK}`,
      ).run();
    },

    async create(requestId, runId) {
      const statements = [
        prepare(`INSERT INTO collector_metadata(key,value_json)
    SELECT '${RESULT_KEY_PREFIX}'||request_id,json_object('request_id',request_id,'run_id',run_id,'state',state,'requested_at',requested_at,'observed_at',observed_at,'finished_at',finished_at,'error',error)
    FROM collection_job WHERE id=1 AND state IN ('succeeded','failed')
    ON CONFLICT(key) DO NOTHING`),
        prepare(
          `INSERT INTO collection_job(id,request_id,run_id,state,requested_at,lease_until,error,retry_at) VALUES(1,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'),${CLOCK}+${LEASE_MS},'',0) ON CONFLICT(id) DO UPDATE SET request_id=excluded.request_id,run_id=excluded.run_id,state=excluded.state,requested_at=excluded.requested_at,lease_until=excluded.lease_until,finished_at=NULL,error='',retry_at=0 WHERE (collection_job.state NOT IN ('queued','running') OR collection_job.lease_until<=${CLOCK}) AND collection_job.retry_at<=${CLOCK} RETURNING *`,
          requestId,
          runId,
          runId ? "running" : "queued",
        ),
      ];
      const result = await requireDatabase(database).batch(statements);
      return result[1]?.meta.changes === 1 ? current() : null;
    },

    async markDispatchFailed(requestId, message, delayMs) {
      await prepare(
        `UPDATE collection_job SET state='failed',error=?,retry_at=${CLOCK}+? WHERE id=1 AND request_id=? AND run_id IS NULL AND state='queued' AND lease_until>${CLOCK}`,
        message,
        delayMs,
        requestId,
      ).run();
    },

    startQueued(runId, requestId) {
      return prepare(
        `UPDATE collection_job SET state='running',run_id=?,lease_until=${CLOCK}+${CLAIMED_LEASE_MS} WHERE id=1 AND request_id=? AND state='queued' AND run_id IS NULL AND lease_until>${CLOCK} RETURNING *`,
        runId,
        requestId,
      ).first<CollectionJobRow>();
    },

    async claimProbe(requestId, stamp) {
      const row = await prepare(
        `INSERT INTO collector_metadata(key,value_json) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json WHERE CAST(value_json AS INTEGER)<${CLOCK}-${PROBE_GATE_MS} RETURNING key`,
        PROBE_KEY_PREFIX + requestId,
        stamp,
      ).first();
      return !!row;
    },

    async failCompletedRun(requestId, runId) {
      await prepare(
        `UPDATE collection_job SET state='failed',finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),error='${CONFIRMATION_FAILED}' WHERE id=1 AND request_id=? AND run_id=? AND state='running' AND lease_until>${CLOCK}`,
        requestId,
        runId,
      ).run();
    },

    async receipt(requestId) {
      const row = await prepare(
        "SELECT value_json FROM collector_metadata WHERE key=?",
        RESULT_KEY_PREFIX + requestId,
      ).first<ValueRow>();
      return row ? row.value_json : null;
    },

    async snapshot(name) {
      const row = await prepare(
        "SELECT value_json FROM collector_metadata WHERE key=?",
        SNAPSHOT_KEY_PREFIX + name,
      ).first<ValueRow>();
      return row ? row.value_json : null;
    },

    async commitFinish({ requestId, runId, success, observedAt, snapshots }: FinishCommit) {
      const guard = `EXISTS(SELECT 1 FROM collection_job WHERE id=1 AND request_id=? AND run_id=? AND state='running' AND lease_until>${CLOCK})`;
      const values = [requestId, runId];
      const statements: SqlStatement[] = [];
      if (snapshots) {
        statements.push(
          prepare(
            `INSERT INTO collector_metadata(key,value_json) SELECT '${OBSERVED_KEY}',? WHERE ${guard} ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json`,
            JSON.stringify(observedAt),
            ...values,
          ),
          prepare(
            `DELETE FROM collector_metadata WHERE key LIKE '${SNAPSHOT_KEY_PREFIX}%' AND key<>'${OBSERVED_KEY}' AND ${guard}`,
            ...values,
          ),
        );
        for (const snapshot of snapshots)
          statements.push(
            prepare(
              `INSERT INTO collector_metadata(key,value_json) SELECT ?,? WHERE ${guard} ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json`,
              SNAPSHOT_KEY_PREFIX + snapshot.name,
              snapshot.body,
              ...values,
            ),
          );
      }
      statements.push(
        prepare(`INSERT INTO _checks(ok) SELECT CASE WHEN ${guard} THEN 1 ELSE 0 END`, ...values),
        prepare(
          `UPDATE collection_job SET state=?,observed_at=COALESCE(?,observed_at),error=?,finished_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=1 AND request_id=? AND run_id=? AND state='running' AND lease_until>${CLOCK}`,
          success ? "succeeded" : "failed",
          success ? (observedAt as SqlValue) : null,
          success ? "" : RUN_FAILED,
          ...values,
        ),
        prepare(
          `INSERT INTO _checks(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM collection_job WHERE id=1 AND request_id=? AND run_id=? AND lease_until>${CLOCK}) THEN 1 ELSE 0 END`,
          ...values,
        ),
        prepare("DELETE FROM _checks"),
      );
      const results = await requireDatabase(database).batch(statements);
      return results[results.length - 3]?.meta.changes as number;
    },

    async cleanup(cutoff) {
      await prepare(
        `DELETE FROM collector_metadata WHERE key LIKE '${RESULT_KEY_PREFIX}%' AND json_extract(value_json,'$.requested_at')<?`,
        cutoff,
      ).run();
      await prepare(
        `DELETE FROM collector_metadata WHERE key LIKE '${PROBE_KEY_PREFIX}%' AND CAST(value_json AS INTEGER)<${CLOCK}-${PROBE_RETENTION_MS}`,
      ).run();
      await prepare(
        `DELETE FROM collector_metadata WHERE key LIKE '${SNAPSHOT_KEY_PREFIX}%' AND EXISTS(SELECT 1 FROM collector_metadata stamp WHERE stamp.key='${OBSERVED_KEY}' AND json_extract(stamp.value_json,'$')<?)`,
        cutoff,
      ).run();
    },
  };
}
