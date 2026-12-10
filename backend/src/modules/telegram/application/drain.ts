import { announcementApp } from "../domain/announcement-url.ts";
import { configuredTelegram, type ConfiguredTelegram } from "../domain/configuration.ts";
import { DeliveryProblem, bindingConflict } from "../domain/delivery-problem.ts";
import { PAUSING_REASONS, planFailure, type DrainPhase } from "../domain/failure-policy.ts";
import { announcement, vacancyAnnouncement } from "./announcement.ts";
import type { TelegramDeps } from "./deps.ts";
import type { ControlRow, QueueJob, QueueName } from "./ports.ts";
import { preflight } from "./preflight.ts";
import { proposalStatus } from "./proposal-status.ts";

export interface DrainResult {
  state: string;
}

interface DrainRun {
  queue: QueueName;
  job: QueueJob | null;
  method: string | null;
  attempted: boolean;
  phase: DrainPhase;
}

interface SentMessage {
  message_id?: unknown;
  chat?: { id?: unknown };
}

type Failure = Partial<DeliveryProblem> & { reason?: string };

export async function drain(deps: TelegramDeps, now: Date = new Date()): Promise<DrainResult> {
  const telegram = configuredTelegram(deps.config);
  if (!telegram) return { state: "disabled" };
  const { repository } = deps;
  const ready = await repository.readiness();
  if (!ready?.has_work) return { state: "idle" };
  if (!ready.ready) return { state: "busy" };
  const token = crypto.randomUUID();
  const control = await repository.acquireLease(token);
  if (!control) return { state: "busy" };
  const run: DrainRun = { queue: "telegram_outbox", job: null, method: null, attempted: false, phase: "preflight" };
  try {
    return await deliver(deps, telegram, control, token, run, now);
  } catch (error) {
    return await handleFailure(deps, control, token, run, error as Failure, now);
  } finally {
    await repository.releaseLease(token);
  }
}

async function deliver(
  deps: TelegramDeps,
  telegram: ConfiguredTelegram,
  control: ControlRow,
  token: string,
  run: DrainRun,
  now: Date,
): Promise<DrainResult> {
  const { repository } = deps;
  for (const queue of ["telegram_outbox", "telegram_vacancies"] as const)
    await repository.classifyInterrupted(queue, token);
  run.job = await repository.nextAnnouncement(token);
  if (!run.job) {
    run.queue = "telegram_vacancies";
    run.job = await repository.nextVacancy(token);
  }
  const { queue, job } = run;
  const resumedBot = control.paused === 2 ? await preflight(deps, telegram, control, token) : null;
  if (!job) return { state: control.paused === 2 ? "queue_resumed" : "idle" };
  const botId = resumedBot ?? (await preflight(deps, telegram, control, token));
  const p = await repository.readProposal(job.parent_id || job.proposal_id);
  if (!p) return { state: "gone" };
  if (job.chat_id && (job.chat_id !== telegram.chatId || job.bot_id !== botId))
    throw new DeliveryProblem("destination_changed");
  const vacancy = queue === "telegram_vacancies";
  if (!job.message_id && (proposalStatus(p, now) !== "active" || (vacancy && (job.obsolete || p.enrollment_closed)))) {
    const suppressed = await repository.suppress(queue, job, token);
    return { state: suppressed ? "suppressed" : "superseded" };
  }
  run.phase = "source";
  const app = announcementApp(deps.config);
  const { roster, catalog } = await deps.game.load();
  const body: Record<string, unknown> = { chat_id: telegram.chatId, ...announcement(p, roster, catalog, app, now) };
  if (vacancy) {
    const dungeon = catalog.dungeons.find((d) => d.id === p.dungeon_id)?.name || p.dungeon_id;
    Object.assign(body, vacancyAnnouncement(job.seat, dungeon, app, p.id));
  }
  run.method = job.message_id ? "editMessageText" : "sendMessage";
  if (job.message_id) body.message_id = job.message_id;
  else {
    body.disable_notification = false;
    body.allow_paid_broadcast = false;
  }
  run.phase = "claim";
  const fenced = await repository.claim(queue, { job, chatId: telegram.chatId, botId, revision: p.revision, token });
  if (!fenced) return { state: "superseded" };
  run.attempted = true;
  run.phase = "delivery";
  let result: SentMessage;
  try {
    result = (await deps.bot.call(telegram.botToken, run.method, body)) as SentMessage;
  } catch (error) {
    if ((error as Failure).reason !== "not_modified" || !job.message_id) throw error;
    result = { message_id: job.message_id, chat: { id: telegram.chatId } };
  }
  if (!Number.isSafeInteger(result?.message_id) || String(result?.chat?.id) !== telegram.chatId)
    throw new DeliveryProblem("response_ambiguous");
  let saved: boolean;
  try {
    saved = await repository.acknowledge(queue, { job, messageId: result.message_id as number, token });
  } catch (error) {
    if (bindingConflict(error)) throw new DeliveryProblem("message_binding_conflict");
    throw error;
  }
  return { state: saved ? "delivered" : "lease_lost" };
}

async function handleFailure(
  deps: TelegramDeps,
  control: ControlRow,
  token: string,
  run: DrainRun,
  error: Failure,
  now: Date,
): Promise<DrainResult> {
  if (error.reason === "lease_lost") return { state: "lease_lost" };
  const { repository } = deps;
  const { queue, job, phase, attempted } = run;
  const { reason, state, delay, failures, preparation } = planFailure({
    error,
    attempted,
    method: run.method,
    phase,
    job,
  });
  if (!job) {
    if (control.paused !== 2 || phase !== "preflight") return { state: "lease_lost" };
    const paused = PAUSING_REASONS.includes(reason) ? 1 : 2;
    const saved = await repository.failControl(
      paused,
      (reason === "rate_limited" ? delay : paused === 1 ? 0 : 300) * 1000,
      token,
    );
    return { state: saved ? (paused === 1 ? "blocked" : "preflight_retry") : "lease_lost" };
  }
  if (reason === "rate_limited") {
    if (!(await repository.delayQueue(delay * 1000, token))) return { state: "lease_lost" };
  }
  const diagnostic = JSON.stringify({
    reason,
    http_status: error.status || null,
    observed_at: now.toISOString(),
    attempt_version: job.version,
    stage: phase,
    dataset: error.dataset || null,
    retry_count: failures,
  });
  const saved = await repository.recordFailure(queue, {
    job,
    attempted,
    state,
    delayMs: delay * 1000,
    refund: attempted && reason === "rate_limited" ? 1 : 0,
    diagnostic,
    token,
  });
  if (!saved) return { state: "lease_lost" };
  if (reason !== "rate_limited" && preparation && saved.state === "pending") {
    if (!(await repository.delayQueue(delay * 1000, token))) return { state: "lease_lost" };
  }
  if (PAUSING_REASONS.includes(reason) && control.paused === 2) {
    if (!(await repository.pauseResumed(token))) return { state: "lease_lost" };
  } else if (PAUSING_REASONS.includes(reason) && saved.version === job.version) {
    if (!(await repository.pauseBlocked(queue, { job, diagnostic, token }))) return { state: "superseded" };
  }
  return { state: saved.state };
}
