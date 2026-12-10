import type {
  AtomicCommand,
  AtomicCommandSpec,
  CommitResult,
  StatementCollector,
} from "../application/atomic-command.ts";
import type { SqlDatabase, SqlStatement, SqlValue } from "../application/sql.ts";
import { AppError } from "../domain/app-error.ts";
import { MISSING_REQUEST_ID, REQUEST_ID_REUSED } from "../domain/messages.ts";
import { canonicalJson, sha256Hex } from "./web-crypto.ts";

const REQUEST_ID = /^[-a-zA-Z0-9_]{8,100}$/;
const NOT_REPLAYED = "NOT EXISTS (SELECT 1 FROM commands WHERE participant_id=? AND request_id=?)";
const HASH_GUARD =
  "INSERT INTO _checks(ok) SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM commands WHERE participant_id=? AND request_id=? AND body_hash<>?) THEN 1 ELSE 0 END";

const isRequestId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 100 && REQUEST_ID.test(value);

export function createAtomicCommand(db: SqlDatabase): AtomicCommand {
  return {
    async commit({ actorId, path, body, now, build }: AtomicCommandSpec): Promise<CommitResult> {
      const requestId = body.request_id;
      if (!isRequestId(requestId)) throw new AppError(400, MISSING_REQUEST_ID);
      const digest = await sha256Hex(canonicalJson([path, body]));
      const previous = await db
        .prepare("SELECT body_hash FROM commands WHERE participant_id=? AND request_id=?")
        .bind(actorId, requestId)
        .first<{ body_hash: string }>();
      if (previous) {
        if (previous.body_hash !== digest) throw new AppError(409, REQUEST_ID_REUSED);
        return { kind: "replayed" };
      }
      const statements: SqlStatement[] = [];
      const add = (sql: string, values: SqlValue[] = []) => statements.push(db.prepare(sql).bind(...values));
      const collector: StatementCollector = {
        add,
        guard: (condition, values = []) =>
          add(`INSERT INTO _checks(ok) SELECT CASE WHEN (${condition}) THEN 1 ELSE 0 END WHERE ${NOT_REPLAYED}`, [
            ...values,
            actorId,
            requestId,
          ]),
        mutate: (sql, values = []) => add(sql.replaceAll("$ONCE", NOT_REPLAYED), [...values, actorId, requestId]),
      };
      add(HASH_GUARD, [actorId, requestId, digest]);
      await build(collector);
      add(`INSERT INTO commands(participant_id,request_id,body_hash,created_at) SELECT ?,?,?,? WHERE ${NOT_REPLAYED}`, [
        actorId,
        requestId,
        digest,
        now.toISOString(),
        actorId,
        requestId,
      ]);
      add("DELETE FROM _checks");
      try {
        await db.batch(statements);
      } catch {
        return { kind: "conflict" };
      }
      return { kind: "committed" };
    },
  };
}
