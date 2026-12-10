import assert from "node:assert/strict";
import { test } from "node:test";
import { Accounts } from "../legacy-registry.mjs";
import { installLegacySlots, LEGACY_SLOT_PROVIDERS } from "./bridges/legacy-slots.ts";
import { createTestDeps } from "./testing/fakes.ts";

test("composition exposes one api per module", () => {
  const { deps } = createTestDeps();
  assert.deepEqual(Object.keys(deps.apis).sort(), [
    "accounts",
    "auction",
    "booking",
    "collection",
    "maintenance",
    "publication",
    "telegram",
  ]);
  for (const api of Object.values(deps.apis)) assert.equal(typeof api, "object");
});

test("no module is registered in the legacy slots until it is ported", () => {
  assert.deepEqual(LEGACY_SLOT_PROVIDERS, []);
});

test("installing slot providers replaces the legacy implementation and a reinstall restores it", async () => {
  const original = Accounts.authorize;
  const ported = { id: "ported" } as never;
  const request = new Request("https://fixture.test/");
  installLegacySlots([{ Accounts: { authorize: async () => ported } as never }]);
  try {
    assert.equal(await Accounts.authorize(request, {} as never), ported);
  } finally {
    installLegacySlots();
  }
  assert.equal(Accounts.authorize, original);
});
