import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AtomicCommandSpec,
  CommitResult,
  StatementCollector,
} from "../../../shared/application/atomic-command.ts";
import type { SqlValue } from "../../../shared/application/sql.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import type { AccountActor } from "../../accounts/application/public.ts";
import type { TelegramProposal } from "../../telegram/application/public.ts";
import { COMMAND_CONFLICT } from "../domain/messages.ts";
import { createBookingStatements } from "../infrastructure/booking-statements.ts";
import { executeCommand } from "./execute-command.ts";
import type { BookingDeps } from "./ports.ts";

const NOW = new Date("2026-12-05T20:00:00.000Z");
const ACTOR = { id: "user-a", organizer: false } as AccountActor;
const ORGANIZER = { id: "user-o", organizer: true } as AccountActor;

interface Recorded {
  readonly kind: "add" | "guard" | "mutate";
  readonly sql: string;
  readonly values: SqlValue[];
}

function setup(
  options: {
    owned?: string[];
    roster?: string[];
    proposal?: Partial<TelegramProposal> | null;
    result?: CommitResult;
  } = {},
) {
  const calls: string[] = [];
  const statements: Recorded[] = [];
  const specs: AtomicCommandSpec[] = [];
  const collector: StatementCollector = {
    add: (sql, values = []) => void statements.push({ kind: "add", sql, values }),
    guard: (sql, values = []) => void statements.push({ kind: "guard", sql, values }),
    mutate: (sql, values = []) => void statements.push({ kind: "mutate", sql, values }),
  };
  const deps = {
    accounts: {
      refreshOwnership: async () => void calls.push("refresh"),
      owned: async () => {
        calls.push("owned");
        return options.owned ?? ["a"];
      },
      assertOwned: async (_actor: AccountActor, id: string) => void calls.push(`assertOwned:${id}`),
    },
    publication: {
      validateDungeon: async (id: unknown, booking?: boolean) => void calls.push(`dungeon:${String(id)}:${booking}`),
      roster: async () => {
        calls.push("roster");
        return { members: (options.roster ?? ["a"]).map((id) => ({ id })) };
      },
    },
    telegram: {
      readProposal: async (id: string) => {
        calls.push(`proposal:${id}`);
        return options.proposal === null
          ? null
          : ({ slot: "slot-1", is_current: 1, ...options.proposal } as TelegramProposal);
      },
      enqueue: (_sink: unknown, _actor: unknown, body: { slot?: string }, path: string) =>
        void calls.push(`enqueue:${path}:${body.slot}`),
      enqueueWithdrawal: (_sink: unknown, _actor: unknown, body: { slot?: string }) =>
        void calls.push(`withdrawal:${body.slot}`),
    },
    repository: {
      daySuggestedTime: async () => {
        calls.push("day");
        return null;
      },
    },
    statements: createBookingStatements(),
    command: {
      commit: async (spec: AtomicCommandSpec): Promise<CommitResult> => {
        specs.push(spec);
        await spec.build(collector);
        return options.result ?? { kind: "committed" };
      },
    },
    sha256Hex: async (value: string) => {
      calls.push(`hash:${value}`);
      return "0123456789abcdef".repeat(4);
    },
    newId: () => "audit-id",
  } as unknown as BookingDeps;
  return { deps, calls, statements, specs };
}

const failsWith = (status: number, message: string) => (error: unknown) =>
  error instanceof AppError && error.status === status && error.message === message;

const run = (deps: BookingDeps, path: string, body: Record<string, unknown>, actor = ACTOR) =>
  executeCommand(deps, actor, path, body, NOW);

test("an unknown path still checks character ownership first, then answers 404 before any catalog or roster call", async () => {
  const { deps, calls, specs } = setup();
  await assert.rejects(run(deps, "/nope", { character_id: "a" }), failsWith(404, "Operazione non trovata."));
  assert.deepEqual(calls, ["assertOwned:a"]);
  assert.equal(specs.length, 0);
});

test("propose, change-dungeon and edit-proposal need a verified character unless the actor is an organizer", async () => {
  for (const path of ["/propose", "/change-dungeon", "/edit-proposal"]) {
    const { deps, calls } = setup({ owned: [] });
    await assert.rejects(
      run(deps, path, { dungeon_id: "d" }),
      failsWith(403, "È richiesto almeno un personaggio verificato del roster."),
      path,
    );
    assert.deepEqual(calls, ["refresh", "owned"], path);
  }
  const { deps, calls } = setup({ owned: [] });
  await assert.rejects(run(deps, "/propose", { dungeon_id: "d" }, ORGANIZER), failsWith(400, "Orario non valido."));
  assert.deepEqual(calls.slice(0, 2), ["refresh", "dungeon:d:true"]);
  assert.ok(!calls.includes("owned"));
});

test("completion validates the dungeon without the five-player rule and needs no slot", async () => {
  const { deps, calls, specs } = setup();
  await run(deps, "/completion", { request_id: "request-0001", character_id: "a", dungeon_id: "d", completed: true });
  assert.deepEqual(calls, ["assertOwned:a", "dungeon:d:false", "roster", "enqueue:/completion:undefined"]);
  assert.equal(specs[0]?.path, "/completion");
});

test("preflight failures come before the roster is read", async () => {
  const { deps, calls } = setup();
  await assert.rejects(
    run(deps, "/edit-proposal", { character_id: "a", dungeon_id: "d", revision: 0 }),
    failsWith(400, "Revisione della proposta non valida."),
  );
  assert.ok(!calls.includes("roster"));
});

test("a character missing from the roster is rejected before any proposal lookup", async () => {
  const { deps, calls } = setup({ roster: ["b"] });
  await assert.rejects(
    run(deps, "/reserve", { character_id: "a", proposal_id: "p1", role: "dps", revision: 1 }),
    failsWith(400, "Personaggio non presente nel roster attuale."),
  );
  assert.ok(!calls.some((call) => call.startsWith("proposal:")));
});

test("a proposal id resolves to its slot, and the hashed body keeps unknown keys", async () => {
  const { deps, specs } = setup();
  await run(deps, "/leave", { request_id: "request-0001", proposal_id: "p1", slot: "ignored", extra: [1] });
  assert.deepEqual(specs[0]?.body, { request_id: "request-0001", proposal_id: "p1", slot: "slot-1", extra: [1] });
});

test("a proposal that is not the current instance is a 409", async () => {
  for (const proposal of [null, { is_current: 0 }] as const) {
    const { deps, specs } = setup({ proposal });
    await assert.rejects(run(deps, "/leave", { proposal_id: "p1" }), failsWith(409, "Proposta non disponibile."));
    assert.equal(specs.length, 0);
  }
});

test("a day proposal derives its slot from the actor and request id, never from the body slot", async () => {
  const { deps, calls, specs } = setup();
  await run(deps, "/propose", {
    request_id: "request-0001",
    date: "2026-12-05",
    slot: "client-chosen",
    dungeon_id: "d",
  });
  assert.ok(calls.includes("hash:user-a:request-0001"));
  assert.equal(specs[0]?.body.slot, "01234567-89ab-cdef-0123-456789abcdef");
});

test("a day proposal outside the next seven days or with a bad time is rejected before hashing", async () => {
  const { deps, calls } = setup();
  await assert.rejects(
    run(deps, "/propose", { request_id: "request-0001", date: "2027-01-01", dungeon_id: "d" }),
    failsWith(400, "Scegli una delle sette date disponibili."),
  );
  await assert.rejects(
    run(deps, "/propose", { request_id: "request-0001", date: "2026-12-05", dungeon_id: "d", suggested_time: "9:00" }),
    failsWith(400, "Orario indicativo non valido."),
  );
  assert.ok(!calls.some((call) => call.startsWith("hash:")));
});

test("every command except completion needs a text slot", async () => {
  const { deps, specs } = setup();
  for (const slot of [undefined, "", 5, "x".repeat(101)])
    await assert.rejects(
      run(deps, "/cancel", { request_id: "request-0001", slot, revision: 1 }),
      failsWith(400, "Orario non valido."),
    );
  assert.equal(specs.length, 0);
});

test("a conflicting batch is a 409 with the old message and a replay succeeds silently", async () => {
  const conflict = setup({ result: { kind: "conflict" } });
  await assert.rejects(
    run(conflict.deps, "/cancel", { request_id: "request-0001", slot: "s", revision: 1 }),
    failsWith(409, COMMAND_CONFLICT),
  );
  const replay = setup({ result: { kind: "replayed" } });
  await run(replay.deps, "/cancel", { request_id: "request-0001", slot: "s", revision: 1 });
});

test("/leave queues the withdrawal before the reservation delete, then audit, then the Telegram enqueue", async () => {
  const { deps, calls, statements } = setup();
  const order: string[] = [];
  const base = deps.statements;
  const traced = {
    ...deps,
    statements: {
      ...base,
      deleteReservation: (...args: Parameters<typeof base.deleteReservation>) => {
        order.push("deleteReservation");
        base.deleteReservation(...args);
      },
      recordAudit: (...args: Parameters<typeof base.recordAudit>) => {
        order.push("audit");
        base.recordAudit(...args);
      },
    },
    telegram: {
      ...deps.telegram,
      enqueueWithdrawal: (...args: Parameters<typeof deps.telegram.enqueueWithdrawal>) => {
        order.push("withdrawal");
        deps.telegram.enqueueWithdrawal(...args);
      },
      enqueue: (...args: Parameters<typeof deps.telegram.enqueue>) => {
        order.push("enqueue");
        deps.telegram.enqueue(...args);
      },
    },
  } as BookingDeps;
  await run(traced, "/leave", { request_id: "request-0001", proposal_id: "p1" });
  assert.deepEqual(order, ["withdrawal", "deleteReservation", "audit", "enqueue"]);
  assert.deepEqual(
    statements.map(({ kind }) => kind),
    ["guard", "mutate", "mutate"],
  );
  assert.deepEqual(calls.slice(-2), ["withdrawal:slot-1", "enqueue:/leave:slot-1"]);
});

test("an enrollment command checks the flag after its revision guard has been queued", async () => {
  const { deps, statements } = setup();
  await assert.rejects(
    run(deps, "/enrollment", { request_id: "request-0001", slot: "s", revision: 1, closed: "yes" }),
    failsWith(400, "Stato iscrizioni non valido."),
  );
  assert.equal(statements.length, 2);
  assert.ok(statements.every(({ kind }) => kind === "guard"));
});

test("the audit target is the slot, falling back to the character", async () => {
  const withSlot = setup();
  await run(withSlot.deps, "/completion", {
    request_id: "request-0001",
    character_id: "a",
    dungeon_id: "d",
    completed: null,
    slot: "s",
  });
  const withoutSlot = setup();
  await run(withoutSlot.deps, "/completion", {
    request_id: "request-0001",
    character_id: "a",
    dungeon_id: "d",
    completed: null,
  });
  const target = (recorded: Recorded[]) => recorded.find(({ sql }) => sql.startsWith("INSERT INTO audit"))?.values[3];
  assert.equal(target(withSlot.statements), "s");
  assert.equal(target(withoutSlot.statements), "a");
});
