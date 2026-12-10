import assert from "node:assert/strict";
import { test } from "node:test";
import OldAccounts from "../../../../account.mjs";
import { Accounts } from "../../../../legacy-registry.mjs";
import { seedAccount } from "../../../../../tests/support/session.mjs";
import { installLegacySlots } from "../../../bridges/legacy-slots.ts";
import { createTestDatabase } from "../../../testing/test-database.ts";
import { accountsLegacySlot } from "../module.ts";

const HOST = "https://guildbase.test";

test("the committed slot replaces every old accounts function the old consumers call", () => {
  assert.ok(accountsLegacySlot);
  installLegacySlots();
  try {
    for (const member of [
      "route",
      "session",
      "authorize",
      "csrf",
      "owned",
      "assertOwned",
      "refreshOwnership",
      "cleanup",
      "me",
    ] as const)
      assert.notEqual(Accounts[member], OldAccounts[member], member);
  } finally {
    installLegacySlots();
  }
});

test("old consumers reach the new module with the old defaults for an omitted clock and admin flag", async () => {
  const db = createTestDatabase();
  const env = { DB: db, ORGANIZERS_ENABLED: "true", TEST_ROSTER: { members: [{ id: "1" }] } };
  const user = await seedAccount(db, { id: "u1", characterIds: ["1"], now: new Date() });
  const boss = await seedAccount(db, { id: "boss", organizer: true, now: new Date() });
  installLegacySlots();
  try {
    const get = (cookie: string, path = "/account/me") => new Request(HOST + path, { headers: { Cookie: cookie } });
    const actor = await Accounts.authorize(get(user.cookie), env);
    assert.equal(actor.id, "u1");
    assert.equal(actor.organizer, false);
    await assert.rejects(
      () => Accounts.authorize(get(user.cookie), env, undefined, true),
      (error: unknown) => (error as { status?: number }).status === 403,
    );
    assert.equal((await Accounts.authorize(get(boss.cookie), env, undefined, true)).organizer, true);
    assert.equal((await Accounts.session(get(user.cookie), env))?.id, "u1");
    assert.deepEqual(await Accounts.owned(env, actor), ["1"]);
    await Accounts.assertOwned(env, actor, "1");
    await Accounts.refreshOwnership(env, actor);
    assert.equal((await Accounts.me(env, actor, new Date())).character_ids[0], "1");
    const response = await Accounts.route(get(user.cookie, "/account/session"), env);
    assert.equal(response?.status, 200);
    assert.equal(await Accounts.route(get(user.cookie, "/agenda"), env), null);
    await Accounts.cleanup(env);
    assert.throws(
      () => Accounts.csrf(new Request(HOST + "/x", { method: "POST" }), actor),
      (error: unknown) => (error as { status?: number }).status === 403,
    );
  } finally {
    installLegacySlots();
  }
});
