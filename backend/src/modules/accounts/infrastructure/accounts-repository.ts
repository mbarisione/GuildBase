import type { SqlDatabase, SqlStatement } from "../../../shared/application/sql.ts";
import type { OwnershipStatus } from "../application/public.ts";
import type {
  AccountListing,
  AccountRow,
  AccountsRepository,
  OwnershipRecord,
  PreferencesRow,
  SessionRow,
  TokenRow,
} from "../application/ports.ts";
import { ISSUER, PROFILE_ENDPOINT } from "../domain/constants.ts";

const missing = (): never => {
  throw new TypeError("The DB binding is not configured");
};

export const missingDatabase: SqlDatabase = { prepare: missing, batch: missing };

const idOf = (row: { character_id: string }): string => row.character_id;

export function createAccountsRepository(db: SqlDatabase): AccountsRepository {
  const run = async (statement: SqlStatement): Promise<void> => {
    await statement.run();
  };
  return {
    findSession: (tokenHash, now) =>
      db
        .prepare(
          `SELECT s.*,a.participant_id,a.subject,a.display_name,a.disabled_at,p.nickname,EXISTS(SELECT 1 FROM account_roles r WHERE r.account_id=a.id) AS organizer FROM account_sessions s JOIN accounts a ON a.id=s.account_id JOIN participants p ON p.id=a.participant_id WHERE s.token_hash=? AND s.expires_at>?`,
        )
        .bind(tokenHash, now)
        .first<SessionRow>(),

    findOwnershipRecord: (accountId) =>
      db.prepare("SELECT * FROM ownership_status WHERE account_id=?").bind(accountId).first<OwnershipRecord>(),

    findOwnershipStatus: (accountId) =>
      db
        .prepare(
          "SELECT outcome,endpoint,http_status,observed_at,last_valid_at,character_count,guild_count,message FROM ownership_status WHERE account_id=?",
        )
        .bind(accountId)
        .first<OwnershipStatus>(),

    saveOwnershipStatus: (entry) =>
      run(
        db
          .prepare(
            `INSERT INTO ownership_status VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET outcome=excluded.outcome,http_status=excluded.http_status,observed_at=excluded.observed_at,last_valid_at=CASE WHEN ? THEN excluded.last_valid_at ELSE ownership_status.last_valid_at END,character_count=excluded.character_count,guild_count=excluded.guild_count,message=excluded.message`,
          )
          .bind(
            entry.accountId,
            entry.outcome,
            PROFILE_ENDPOINT,
            entry.httpStatus,
            entry.observedAt,
            entry.lastValidAt,
            entry.characterCount,
            entry.guildCount,
            entry.message,
            entry.valid ? 1 : 0,
          ),
      ),

    findTokens: (accountId) =>
      db.prepare("SELECT * FROM account_tokens WHERE account_id=?").bind(accountId).first<TokenRow>(),

    saveTokens: (entry) =>
      run(
        db
          .prepare(
            "INSERT INTO account_tokens VALUES (?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET access_cipher=excluded.access_cipher,refresh_cipher=excluded.refresh_cipher,expires_at=excluded.expires_at,stored_at=CASE WHEN ? THEN account_tokens.stored_at ELSE excluded.stored_at END",
          )
          .bind(
            entry.accountId,
            entry.accessCipher,
            entry.refreshCipher,
            entry.expiresAt,
            entry.storedAt,
            entry.keepStoredAt ? 1 : 0,
          ),
      ),

    ownedProofCharacters: async (participantId, accountId, now) =>
      (
        await db
          .prepare(
            `SELECT o.character_id FROM ownership_proofs o JOIN participant_characters p ON p.character_id=o.character_id AND p.participant_id=? WHERE o.account_id=? AND o.active=1 AND o.expires_at>?`,
          )
          .bind(participantId, accountId, now)
          .all<{ character_id: string }>()
      ).results.map(idOf),

    activeProofCharacters: async (accountId, now) =>
      (
        await db
          .prepare("SELECT character_id FROM ownership_proofs WHERE account_id=? AND active=1 AND expires_at>?")
          .bind(accountId, now)
          .all<{ character_id: string }>()
      ).results.map(idOf),

    proofConflicts: async (accountId, participantId, now) =>
      (
        await db
          .prepare(
            `SELECT o.character_id FROM ownership_proofs o JOIN participant_characters p ON p.character_id=o.character_id WHERE o.account_id=? AND o.active=1 AND o.expires_at>? AND p.participant_id<>?`,
          )
          .bind(accountId, now, participantId)
          .all<{ character_id: string }>()
      ).results.map(idOf),

    replaceProofs: async (change) => {
      const queries: SqlStatement[] = [];
      if (change.deactivateExisting)
        queries.push(db.prepare("UPDATE ownership_proofs SET active=0 WHERE account_id=?").bind(change.accountId));
      for (const id of change.characterIds) {
        queries.push(
          db
            .prepare(
              `INSERT INTO ownership_proofs VALUES (?,?,?,?,1) ON CONFLICT(account_id,character_id) DO UPDATE SET verified_at=excluded.verified_at,expires_at=excluded.expires_at,active=1`,
            )
            .bind(change.accountId, id, change.verifiedAt, change.expiresAt),
        );
        queries.push(
          db.prepare("INSERT OR IGNORE INTO participant_characters SELECT ?,?").bind(change.participantId, id),
        );
      }
      if (queries.length) await db.batch(queries);
    },

    findPreferences: (accountId) =>
      db.prepare("SELECT * FROM account_preferences WHERE account_id=?").bind(accountId).first<PreferencesRow>(),

    updatePreferences: (accountId, version, ids, mainId, dismissed) =>
      db
        .prepare(
          "UPDATE account_preferences SET selected_ids=?,main_id=?,dismissed=?,version=version+1 WHERE account_id=? AND version=? RETURNING version",
        )
        .bind(JSON.stringify(ids), mainId, dismissed ? 1 : 0, accountId, version)
        .first<{ version: number }>(),

    isOrganizerBootstrapped: async () =>
      !!(await db.prepare("SELECT 1 FROM account_settings WHERE key='organizer_bootstrapped'").first()),

    countLoginAttempt: async (key, expiresAt) => {
      const row = await db
        .prepare("INSERT INTO auth_rate VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count")
        .bind(key, expiresAt)
        .first<{ count: number }>();
      if (!row) throw new TypeError("The login attempt counter returned no row");
      return row.count;
    },

    startOAuthTransaction: (stateHash, browserHash, createdAt, expiresAt) =>
      run(
        db
          .prepare("INSERT INTO oauth_transactions VALUES (?,?,?,?,NULL)")
          .bind(stateHash, browserHash, createdAt, expiresAt),
      ),

    saveOAuthDestination: (stateHash, proposalId) =>
      run(db.prepare("INSERT INTO oauth_destinations VALUES (?,?)").bind(stateHash, proposalId)),

    consumeOAuthTransaction: (stateHash, browserHash, now) =>
      db
        .prepare(
          "UPDATE oauth_transactions SET consumed_at=? WHERE state_hash=? AND browser_hash=? AND consumed_at IS NULL AND expires_at>? RETURNING state_hash",
        )
        .bind(now, stateHash, browserHash, now)
        .first<{ state_hash: string }>(),

    findOAuthDestination: async (stateHash) =>
      (
        await db
          .prepare("SELECT proposal_id FROM oauth_destinations WHERE state_hash=?")
          .bind(stateHash)
          .first<{ proposal_id: string }>()
      )?.proposal_id ?? null,

    findAccount: (issuer, subject) =>
      db.prepare("SELECT * FROM accounts WHERE issuer=? AND subject=?").bind(issuer, subject).first<AccountRow>(),

    createAccount: async (account) => {
      await db.batch([
        db
          .prepare("INSERT INTO participants VALUES (?,?,?,?)")
          .bind(account.participantId, account.nickname, account.participantTokenHash, account.createdAt),
        db
          .prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?,NULL)")
          .bind(
            account.accountId,
            ISSUER,
            account.subject,
            account.participantId,
            account.displayName,
            account.createdAt,
            account.createdAt,
          ),
        db.prepare("INSERT INTO account_preferences(account_id) VALUES (?)").bind(account.accountId),
      ]);
    },

    recordLogin: (accountId, at, displayName) =>
      run(db.prepare("UPDATE accounts SET last_login_at=?,display_name=? WHERE id=?").bind(at, displayName, accountId)),

    replaceSession: async (session) => {
      const queries: SqlStatement[] = [];
      if (session.previousTokenHash)
        queries.push(db.prepare("DELETE FROM account_sessions WHERE token_hash=?").bind(session.previousTokenHash));
      queries.push(
        db
          .prepare("INSERT INTO account_sessions VALUES (?,?,?,?,?,?)")
          .bind(
            session.tokenHash,
            session.sessionId,
            session.accountId,
            session.csrfToken,
            session.createdAt,
            session.expiresAt,
          ),
      );
      await db.batch(queries);
    },

    recordOAuthFailure: (diagnostic) =>
      run(
        db
          .prepare(
            "INSERT INTO account_settings VALUES ('oauth_last_failure',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          )
          .bind(diagnostic),
      ),

    deleteSessionByToken: (tokenHash) =>
      run(db.prepare("DELETE FROM account_sessions WHERE token_hash=?").bind(tokenHash)),

    deleteSessionsOfAccount: (accountId) =>
      run(db.prepare("DELETE FROM account_sessions WHERE account_id=?").bind(accountId)),

    listAccounts: async () =>
      (
        await db
          .prepare(
            "SELECT a.id,a.subject,a.display_name,p.nickname,EXISTS(SELECT 1 FROM account_roles r WHERE r.account_id=a.id) AS organizer FROM accounts a JOIN participants p ON p.id=a.participant_id",
          )
          .all<AccountListing>()
      ).results,

    bootstrapOrganizer: async (entry) => {
      await db.batch([
        db.prepare("INSERT INTO account_settings VALUES ('organizer_bootstrapped',?)").bind(entry.accountId),
        db.prepare("INSERT INTO account_roles VALUES (?,?)").bind(entry.accountId, "organizer"),
        db
          .prepare("INSERT INTO audit VALUES (?,?,?,?,?)")
          .bind(entry.auditId, entry.participantId, "organizer_bootstrap", entry.accountId, entry.createdAt),
      ]);
    },

    findParticipantByTokenHash: (tokenHash) =>
      db.prepare("SELECT id FROM participants WHERE token_hash=?").bind(tokenHash).first<{ id: string }>(),

    participantCharacters: async (participantId) =>
      (
        await db
          .prepare("SELECT character_id FROM participant_characters WHERE participant_id=?")
          .bind(participantId)
          .all<{ character_id: string }>()
      ).results.map(idOf),

    transferLegacyParticipant: async (transfer) => {
      await db.batch([
        db
          .prepare(
            "INSERT INTO _checks SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM accounts WHERE participant_id=?) AND NOT EXISTS(SELECT 1 FROM groups WHERE creator_id=?) AND NOT EXISTS(SELECT 1 FROM reservations WHERE participant_id=?) AND NOT EXISTS(SELECT 1 FROM completions WHERE participant_id=?) THEN 1 ELSE 0 END",
          )
          .bind(
            transfer.legacyParticipantId,
            transfer.currentParticipantId,
            transfer.currentParticipantId,
            transfer.currentParticipantId,
          ),
        db
          .prepare("UPDATE participant_characters SET participant_id=? WHERE participant_id=?")
          .bind(transfer.legacyParticipantId, transfer.currentParticipantId),
        db
          .prepare("UPDATE accounts SET participant_id=? WHERE id=?")
          .bind(transfer.legacyParticipantId, transfer.accountId),
        db
          .prepare("UPDATE participants SET token_hash=? WHERE id=?")
          .bind(transfer.legacyTokenHash, transfer.legacyParticipantId),
        db.prepare("DELETE FROM participants WHERE id=?").bind(transfer.currentParticipantId),
        db.prepare("DELETE FROM _checks"),
      ]);
    },

    promoteOrganizer: (accountId) =>
      run(
        db
          .prepare(
            "INSERT INTO account_roles SELECT id,'organizer' FROM accounts WHERE id=? AND disabled_at IS NULL ON CONFLICT(account_id) DO NOTHING",
          )
          .bind(accountId),
      ),

    demoteOrganizer: async (accountId) => {
      await db.batch([
        db
          .prepare(
            "INSERT INTO _checks SELECT CASE WHEN (SELECT COUNT(*) FROM account_roles)>1 OR NOT EXISTS(SELECT 1 FROM account_roles WHERE account_id=?) THEN 1 ELSE 0 END",
          )
          .bind(accountId),
        db.prepare("DELETE FROM account_roles WHERE account_id=?").bind(accountId),
        db.prepare("DELETE FROM _checks"),
      ]);
    },

    cleanup: async (cutoffs) => {
      await db.batch([
        db.prepare("DELETE FROM oauth_transactions WHERE expires_at<?").bind(cutoffs.oauthTransactionsBefore),
        db.prepare("DELETE FROM account_sessions WHERE expires_at<?").bind(cutoffs.now),
        db.prepare("DELETE FROM auth_rate WHERE expires_at<?").bind(cutoffs.now),
        db
          .prepare("DELETE FROM account_tokens WHERE (expires_at<? AND refresh_cipher IS NULL) OR stored_at<?")
          .bind(cutoffs.now, cutoffs.tokensStoredBefore),
        db.prepare("DELETE FROM ownership_proofs WHERE verified_at<?").bind(cutoffs.proofsVerifiedBefore),
      ]);
    },
  };
}
