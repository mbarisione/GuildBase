import assert from "node:assert/strict";
import { test } from "node:test";
import { DeliveryProblem, bindingConflict } from "./delivery-problem.ts";
import { planFailure, type FailureInput } from "./failure-policy.ts";

const plan = (input: Partial<FailureInput> & { reason?: string; retry?: number }) =>
  planFailure({
    error: input.reason ? { reason: input.reason, retry: input.retry } : null,
    attempted: input.attempted ?? false,
    method: input.method ?? null,
    phase: input.phase ?? "delivery",
    job: input.job === undefined ? { attempts: 0, last_error: null } : input.job,
  });

test("the reason falls back to the phase when the failure carries none", () => {
  assert.equal(plan({ attempted: true }).reason, "delivery_unconfirmed");
  assert.equal(plan({ phase: "source" }).reason, "source_unavailable");
  assert.equal(plan({ phase: "preflight" }).reason, "preparation_failed");
  assert.equal(plan({ reason: "message_missing" }).reason, "message_missing");
});

test("delivery backoff doubles with the attempts spent and is capped at 3600 seconds", () => {
  const delays = [0, 1, 2, 3, 4, 5, 6, 7, 20].map(
    (attempts) => plan({ attempted: true, method: "editMessageText", job: { attempts, last_error: null } }).delay,
  );
  assert.deepEqual(delays, [30, 60, 120, 240, 480, 960, 1920, 3600, 3600]);
});

test("preparation backoff follows the consecutive failures of the same stage", () => {
  const previous = (stage: string, retry_count: number) => JSON.stringify({ stage, retry_count });
  const failing = (lastError: string | null, phase: "source" | "preflight" = "source") =>
    plan({ phase, job: { attempts: 5, last_error: lastError } });
  assert.deepEqual(failing(null), {
    reason: "source_unavailable",
    state: "pending",
    delay: 30,
    failures: 1,
    preparation: true,
  });
  assert.equal(failing(previous("source", 3)).failures, 4);
  assert.equal(failing(previous("source", 3)).delay, 240);
  assert.equal(failing(previous("preflight", 3)).failures, 1);
  assert.equal(failing(previous("source", 99)).failures, 20);
  assert.equal(failing(previous("source", -4)).failures, 1);
  assert.equal(failing("not json").failures, 1);
  assert.equal(failing(JSON.stringify({ stage: "source", retry_count: "3" })).failures, 1);
});

test("terminal reasons block, unknown first sends turn ambiguous and explicit rejections do not", () => {
  for (const reason of [
    "permission_denied",
    "chat_not_authorized",
    "destination_changed",
    "message_missing",
    "request_rejected",
    "message_binding_conflict",
    "app_not_configured",
  ])
    assert.equal(plan({ reason }).state, "blocked", reason);
  assert.equal(plan({ reason: "response_ambiguous", attempted: true, method: "sendMessage" }).state, "ambiguous");
  assert.equal(plan({ reason: "response_ambiguous", attempted: true, method: "editMessageText" }).state, "pending");
  assert.equal(plan({ reason: "request_rejected", attempted: true, method: "sendMessage" }).state, "blocked");
  assert.equal(plan({ reason: "permission_denied", attempted: true, method: "sendMessage" }).state, "blocked");
  assert.equal(plan({ reason: "rate_limited", retry: 90, attempted: true, method: "sendMessage" }).state, "pending");
});

test("rate limiting uses the server delay and never exhausts the attempt budget", () => {
  const limited = plan({
    reason: "rate_limited",
    retry: 90,
    attempted: true,
    method: "editMessageText",
    job: { attempts: 7, last_error: null },
  });
  assert.equal(limited.delay, 90);
  assert.equal(limited.state, "pending");
});

test("the eighth spent attempt blocks only a pending retry", () => {
  const edit = (attempts: number, reason?: string) =>
    plan({
      ...(reason ? { reason } : {}),
      attempted: true,
      method: "editMessageText",
      job: { attempts, last_error: null },
    });
  assert.equal(edit(6).state, "pending");
  assert.equal(edit(7).state, "blocked");
  assert.equal(edit(7, "message_missing").state, "blocked");
  assert.equal(plan({ phase: "source", job: { attempts: 7, last_error: null } }).state, "pending");
});

test("a binding conflict is recognised from the constraint shape only", () => {
  assert.equal(bindingConflict(new Error("UNIQUE constraint failed: telegram message binding")), true);
  assert.equal(
    bindingConflict(
      new Error(
        "UNIQUE constraint failed: telegram_outbox.bot_id, telegram_outbox.chat_id, telegram_outbox.message_id",
      ),
    ),
    true,
  );
  assert.equal(
    bindingConflict(
      new Error("D1_ERROR", {
        cause: new Error(
          "UNIQUE constraint failed: telegram_vacancies.bot_id, telegram_vacancies.chat_id, telegram_vacancies.message_id",
        ),
      }),
    ),
    true,
  );
  assert.equal(bindingConflict(new Error("UNIQUE constraint failed: telegram_outbox.proposal_id")), false);
  assert.equal(bindingConflict(new Error("private database details")), false);
  assert.equal(bindingConflict(null), false);
  assert.equal(bindingConflict(new DeliveryProblem("x")), false);
});
