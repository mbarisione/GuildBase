import { GROUP_PATHS, configuredTelegram } from "../domain/configuration.ts";
import type { TelegramDeps } from "./deps.ts";
import type { TelegramActor, TelegramCommandBody, TelegramStatementSink } from "./public.ts";

export function enqueue(
  deps: TelegramDeps,
  sink: TelegramStatementSink,
  _actor: TelegramActor,
  body: TelegramCommandBody,
  path: string,
  now: Date,
): void {
  if (!GROUP_PATHS.has(path)) return;
  const { repository } = deps;
  if (path === "/propose") repository.retireCurrentInstance(sink, body.slot);
  repository.createInstance(sink, { id: crypto.randomUUID(), slot: body.slot, now: now.toISOString() });
  repository.refreshInstance(sink, body.slot, now.toISOString());
  repository.queueAnnouncement(sink, {
    slot: body.slot,
    state: configuredTelegram(deps.config) ? "pending" : "disabled",
    now: now.toISOString(),
  });
}

export function enqueueWithdrawal(
  deps: TelegramDeps,
  sink: TelegramStatementSink,
  actor: TelegramActor,
  body: TelegramCommandBody,
  now: Date,
): void {
  const { repository } = deps;
  repository.retireVacancies(sink, body.slot, actor.id);
  repository.queueVacancy(sink, {
    id: crypto.randomUUID(),
    slot: body.slot,
    participantId: actor.id,
    state: configuredTelegram(deps.config) ? "pending" : "disabled",
    now: now.toISOString(),
  });
}
