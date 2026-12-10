import type { LegacyEnv } from "./src/bridges/legacy-env.ts";
import type {
  TelegramActor,
  TelegramCommandBody,
  TelegramProposal,
  TelegramStatementSink,
} from "./src/modules/telegram/application/public.ts";

declare const Telegram: {
  configured(env: LegacyEnv): boolean;
  enqueue(
    sink: TelegramStatementSink,
    env: LegacyEnv,
    actor: TelegramActor,
    body: TelegramCommandBody,
    path: string,
    now: Date,
  ): void;
  enqueueWithdrawal(
    sink: TelegramStatementSink,
    env: LegacyEnv,
    actor: TelegramActor,
    body: TelegramCommandBody,
    now: Date,
  ): void;
  readProposal(env: LegacyEnv, id: string): Promise<TelegramProposal | null>;
  status(proposal: TelegramProposal | null, now?: Date): "expired" | "cancelled" | "active";
  message(
    proposal: TelegramProposal,
    roster: unknown,
    catalog: unknown,
    base?: string,
    now?: Date,
  ): Record<string, unknown>;
  drain(env: LegacyEnv, now?: Date): Promise<{ state: string }>;
  cleanup(env: LegacyEnv, now: Date): Promise<void>;
};
export default Telegram;
