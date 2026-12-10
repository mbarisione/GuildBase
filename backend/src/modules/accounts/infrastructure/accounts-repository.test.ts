import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAccount } from "../../../../../tests/support/session.mjs";
import { createTestDatabase } from "../../../testing/test-database.ts";
import { missingDatabase } from "../../../shared/infrastructure/missing-database.ts";
import { createAccountsRepository } from "./accounts-repository.ts";

const NOW = new Date("2026-12-05T20:00:00.000Z");
const iso = (offset: number) => new Date(NOW.getTime() + offset).toISOString();

test("a missing database fails every use with a plain TypeError", () => {
  assert.throws(() => missingDatabase.prepare("SELECT 1"), TypeError);
  assert.throws(() => missingDatabase.batch([]), TypeError);
  assert.throws(
    () => createAccountsRepository(missingDatabase).findSession("x", "y"),
    (error: unknown) => error instanceof TypeError && !("status" in error),
  );
});

test("replacing proofs with nothing to write issues no statement at all", async () => {
  const db = createTestDatabase();
  const statements: string[] = [];
  const spy = {
    prepare: (sql: string) => {
      statements.push(sql);
      return db.prepare(sql);
    },
    batch: db.batch.bind(db),
  };
  await createAccountsRepository(spy).replaceProofs({
    accountId: "a",
    participantId: "p",
    characterIds: [],
    deactivateExisting: false,
    verifiedAt: iso(0),
    expiresAt: iso(1),
  });
  assert.deepEqual(statements, []);
});

test("an old proof is refreshed in place and reactivated, keeping the participant link untouched", async () => {
  const db = createTestDatabase();
  const repository = createAccountsRepository(db);
  await seedAccount(db, { id: "u1", characterIds: ["1"], now: NOW });
  await repository.replaceProofs({
    accountId: "acct-u1",
    participantId: "someone-else",
    characterIds: ["1"],
    deactivateExisting: true,
    verifiedAt: iso(1000),
    expiresAt: iso(2000),
  });
  assert.deepEqual((await db.prepare("SELECT * FROM ownership_proofs").all()).results, [
    { account_id: "acct-u1", character_id: "1", verified_at: iso(1000), expires_at: iso(2000), active: 1 },
  ]);
  assert.deepEqual((await db.prepare("SELECT * FROM participant_characters").all()).results, [
    { participant_id: "u1", character_id: "1" },
  ]);
});

test("login attempts are counted per key and window", async () => {
  const repository = createAccountsRepository(createTestDatabase());
  assert.equal(await repository.countLoginAttempt("k", iso(600_000)), 1);
  assert.equal(await repository.countLoginAttempt("k", iso(600_000)), 2);
  assert.equal(await repository.countLoginAttempt("other", iso(600_000)), 1);
});

test("a transaction can be consumed once, only before it expires and only by its own browser", async () => {
  const repository = createAccountsRepository(createTestDatabase());
  await repository.startOAuthTransaction("state", "browser", iso(0), iso(300_000));
  await repository.saveOAuthDestination("state", "proposal");
  assert.equal(await repository.consumeOAuthTransaction("state", "other", iso(1)), null);
  assert.equal(await repository.consumeOAuthTransaction("state", "browser", iso(300_000)), null);
  assert.deepEqual(await repository.consumeOAuthTransaction("state", "browser", iso(299_999)), { state_hash: "state" });
  assert.equal(await repository.consumeOAuthTransaction("state", "browser", iso(1)), null);
  assert.equal(await repository.findOAuthDestination("state"), "proposal");
  assert.equal(await repository.findOAuthDestination("unknown"), null);
});

test("saving the ownership status keeps the last valid time across failures", async () => {
  const db = createTestDatabase();
  const repository = createAccountsRepository(db);
  await seedAccount(db, { id: "u1", now: NOW });
  const entry = {
    accountId: "acct-u1",
    outcome: "ok",
    httpStatus: 200,
    observedAt: iso(0),
    lastValidAt: iso(0),
    characterCount: 3,
    guildCount: 2,
    message: "m",
    valid: true,
  };
  await repository.saveOwnershipStatus(entry);
  await repository.saveOwnershipStatus({
    ...entry,
    outcome: "failed",
    httpStatus: null,
    observedAt: iso(5000),
    lastValidAt: null,
    characterCount: null,
    guildCount: null,
    valid: false,
  });
  assert.deepEqual(await repository.findOwnershipStatus("acct-u1"), {
    outcome: "failed",
    endpoint: "https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US",
    http_status: null,
    observed_at: iso(5000),
    last_valid_at: iso(0),
    character_count: null,
    guild_count: null,
    message: "m",
  });
});

test("demoting the only organizer fails and leaves the role in place", async () => {
  const db = createTestDatabase();
  const repository = createAccountsRepository(db);
  await seedAccount(db, { id: "boss", organizer: true, now: NOW });
  await assert.rejects(() => repository.demoteOrganizer("acct-boss"));
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM account_roles").first<{ n: number }>())?.n, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM _checks").first<{ n: number }>())?.n, 0);
  await repository.demoteOrganizer("acct-unknown");
});

test("bootstrapping twice fails on the settings key and writes nothing the second time", async () => {
  const db = createTestDatabase();
  const repository = createAccountsRepository(db);
  await seedAccount(db, { id: "u1", now: NOW });
  await seedAccount(db, { id: "u2", now: NOW });
  assert.equal(await repository.isOrganizerBootstrapped(), false);
  await repository.bootstrapOrganizer({ accountId: "acct-u1", participantId: "u1", auditId: "a1", createdAt: iso(0) });
  assert.equal(await repository.isOrganizerBootstrapped(), true);
  await assert.rejects(() =>
    repository.bootstrapOrganizer({ accountId: "acct-u2", participantId: "u2", auditId: "a2", createdAt: iso(0) }),
  );
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM account_roles").first<{ n: number }>())?.n, 1);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit").first<{ n: number }>())?.n, 1);
});
