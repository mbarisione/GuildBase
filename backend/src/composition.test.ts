import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import OldAccounts from "../account.mjs";
import OldCollection from "../collection.mjs";
import OldTelegram from "../telegram.mjs";
import { Accounts, Collection, Telegram } from "../legacy-registry.mjs";
import { installLegacySlots, LEGACY_SLOT_PROVIDERS } from "./bridges/legacy-slots.ts";
import { createAccountsLegacySlot } from "./modules/accounts/module.ts";
import type { AccountActor, AccountsApi } from "./modules/accounts/application/public.ts";
import type { CollectionApi } from "./modules/collection/application/public.ts";
import { createCollectionLegacySlot } from "./modules/collection/module.ts";
import type { TelegramApi } from "./modules/telegram/application/public.ts";
import { createTelegramLegacySlot } from "./modules/telegram/module.ts";
import { createTestDeps } from "./testing/fakes.ts";

const PUBLIC_MEMBERS = {
  accounts: ["assertOwned", "authorize", "cleanup", "csrf", "me", "owned", "refreshOwnership", "route", "session"],
  auction: ["cleanup", "route"],
  booking: ["route"],
  collection: ["cleanup", "publishedVersion", "route", "snapshotResponse"],
  maintenance: ["cleanup"],
  publication: ["gameResponse", "roster", "route", "validateDungeon"],
  telegram: ["cleanup", "configured", "drain", "enqueue", "enqueueWithdrawal", "readProposal", "status"],
};

const REGISTRY_CALLS = {
  Accounts: ["assertOwned", "authorize", "cleanup", "csrf", "me", "owned", "refreshOwnership", "route", "session"],
  Collection: ["cleanup", "publishedVersion", "route", "snapshotResponse"],
  Telegram: ["cleanup", "configured", "drain", "enqueue", "enqueueWithdrawal", "readProposal", "status"],
};

const REGISTRY = { Accounts, Collection, Telegram };
const OLD = { Accounts: OldAccounts, Collection: OldCollection, Telegram: OldTelegram };

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
}

function recorder<Api>(result: unknown = undefined): { api: Api; calls: Call[] } {
  const calls: Call[] = [];
  const api = new Proxy(
    {},
    {
      get:
        (_target, name) =>
        (...args: unknown[]) => {
          calls.push({ name: String(name), args });
          return Promise.resolve(result);
        },
    },
  ) as Api;
  return { api, calls };
}

const request = new Request("https://fixture.test/");
const actor = { id: "actor" } as AccountActor;

test("composition exposes one api per module with the frozen public members", () => {
  const { deps } = createTestDeps();
  assert.deepEqual(Object.keys(deps.apis).sort(), Object.keys(PUBLIC_MEMBERS));
  for (const [name, api] of Object.entries(deps.apis))
    assert.deepEqual(Object.keys(api).sort(), PUBLIC_MEMBERS[name as keyof typeof PUBLIC_MEMBERS], name);
});

test("the registry slots expose exactly the members auction, collection and worker call through the registry", () => {
  const called: Record<string, Set<string>> = { Accounts: new Set(), Collection: new Set(), Telegram: new Set() };
  for (const file of ["auction.mjs", "collection.mjs", "worker.mjs"]) {
    const code = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    for (const [, slot, member] of code.matchAll(/\b(Accounts|Collection|Telegram)\.(\w+)\(/g))
      called[slot as string]?.add(member as string);
  }
  assert.deepEqual(
    Object.fromEntries(Object.entries(called).map(([slot, members]) => [slot, [...members].sort()])),
    REGISTRY_CALLS,
  );
  assert.deepEqual(Object.keys(createAccountsLegacySlot(() => ({}) as AccountsApi)).sort(), REGISTRY_CALLS.Accounts);
  assert.deepEqual(
    Object.keys(createCollectionLegacySlot(() => ({}) as CollectionApi)).sort(),
    REGISTRY_CALLS.Collection,
  );
  assert.deepEqual(Object.keys(createTelegramLegacySlot(() => ({}) as TelegramApi)).sort(), REGISTRY_CALLS.Telegram);
});

test("each committed slot provider is either null (old default) or the registry implementation", () => {
  installLegacySlots();
  try {
    for (const name of ["Accounts", "Collection", "Telegram"] as const) {
      const provided = LEGACY_SLOT_PROVIDERS.map((slots) => slots[name]).find(Boolean);
      for (const member of REGISTRY_CALLS[name])
        assert.equal(
          (REGISTRY[name] as Record<string, unknown>)[member],
          ((provided ?? OLD[name]) as Record<string, unknown>)[member],
          `${name}.${member}`,
        );
    }
  } finally {
    installLegacySlots();
  }
});

test("a null slot keeps the old default and a reinstall restores it after a provider", async () => {
  for (const name of ["Accounts", "Collection", "Telegram"] as const) {
    installLegacySlots([{ [name]: null }]);
    for (const member of REGISTRY_CALLS[name])
      assert.equal(
        (REGISTRY[name] as Record<string, unknown>)[member],
        (OLD[name] as Record<string, unknown>)[member],
        `${name}.${member} with null`,
      );
  }
  const { api } = recorder<AccountsApi>(actor);
  installLegacySlots([{ Accounts: createAccountsLegacySlot(() => api) }]);
  assert.notEqual(Accounts.authorize, OldAccounts.authorize);
  installLegacySlots([]);
  assert.equal(Accounts.authorize, OldAccounts.authorize);
  installLegacySlots();
});

test("an accounts provider is used by old callers and defaults a missing now like account.mjs", async () => {
  const { api, calls } = recorder<AccountsApi>(actor);
  installLegacySlots([{ Accounts: createAccountsLegacySlot(() => api) }]);
  try {
    const before = Date.now();
    assert.equal(await Accounts.authorize(request, {}), actor);
    await Accounts.owned({}, actor);
    await Accounts.session(request, {});
    await Accounts.refreshOwnership({}, actor);
    await Accounts.assertOwned({}, actor, "c1");
    await Accounts.cleanup({});
    await Accounts.route(request, {});
    const after = Date.now();
    const defaulted = (name: string, index: number) => {
      const call = calls.find((candidate) => candidate.name === name);
      const now = call?.args[index];
      assert.ok(now instanceof Date && now.getTime() >= before && now.getTime() <= after, `${name} now`);
    };
    defaulted("authorize", 1);
    defaulted("owned", 1);
    defaulted("session", 1);
    defaulted("refreshOwnership", 1);
    defaulted("assertOwned", 2);
    defaulted("cleanup", 0);
    assert.equal(calls.find((call) => call.name === "authorize")?.args[2], false);
    assert.ok((calls.find((call) => call.name === "route")?.args[1] as { now: Date }).now instanceof Date);

    const explicit = new Date("2026-12-05T20:00:00Z");
    await Accounts.authorize(request, {}, explicit, true);
    await Accounts.me({}, actor, explicit);
    assert.deepEqual(calls.at(-2)?.args.slice(1), [explicit, true]);
    assert.deepEqual(calls.at(-1)?.args, [actor, explicit]);
    Accounts.csrf(request, actor);
    assert.deepEqual(calls.at(-1)?.args, [request, actor]);
  } finally {
    installLegacySlots();
  }
});

test("a telegram provider is used by old callers and defaults a missing now like telegram.mjs", async () => {
  const { api, calls } = recorder<TelegramApi>({ state: "disabled" });
  installLegacySlots([{ Telegram: createTelegramLegacySlot(() => api) }]);
  try {
    const before = Date.now();
    await Telegram.drain({});
    Telegram.status(null);
    const after = Date.now();
    for (const name of ["drain", "status"]) {
      const now = calls.find((call) => call.name === name)?.args[name === "drain" ? 0 : 1];
      assert.ok(now instanceof Date && now.getTime() >= before && now.getTime() <= after, name);
    }
    const sink = { mutate: () => undefined };
    const body = { slot: "s" };
    const now = new Date("2026-12-05T20:00:00Z");
    Telegram.enqueue(sink, {}, actor, body, "/propose", now);
    Telegram.enqueueWithdrawal(sink, {}, actor, body, now);
    await Telegram.readProposal({}, "p1");
    await Telegram.cleanup({}, now);
    Telegram.configured({});
    assert.deepEqual(
      calls.slice(2).map((call) => call.name),
      ["enqueue", "enqueueWithdrawal", "readProposal", "cleanup", "configured"],
    );
    assert.deepEqual(calls.find((call) => call.name === "enqueue")?.args, [sink, actor, body, "/propose", now]);
    assert.deepEqual(calls.find((call) => call.name === "readProposal")?.args, ["p1"]);
  } finally {
    installLegacySlots();
  }
});

test("a collection provider is used by old callers and reaches accounts through the registry", async () => {
  const collection = recorder<CollectionApi>(null);
  const accounts = recorder<AccountsApi>(["c1"]);
  let received: AccountsApi | undefined;
  installLegacySlots([
    {
      Collection: createCollectionLegacySlot((_core, injected) => {
        received = injected;
        return collection.api;
      }),
      Accounts: createAccountsLegacySlot(() => accounts.api),
    },
  ]);
  try {
    const before = Date.now();
    await Collection.route(request, {}, null);
    await Collection.snapshotResponse({}, "site.json", new Headers());
    await Collection.publishedVersion({});
    await Collection.cleanup({});
    const after = Date.now();
    assert.deepEqual(
      collection.calls.map((call) => call.name),
      ["route", "snapshotResponse", "publishedVersion", "cleanup"],
    );
    const now = collection.calls.at(-1)?.args[0];
    assert.ok(now instanceof Date && now.getTime() >= before && now.getTime() <= after);
    assert.deepEqual(await received?.owned(actor, new Date(0)), ["c1"]);
    assert.equal(accounts.calls[0]?.name, "owned");
  } finally {
    installLegacySlots();
  }
});
