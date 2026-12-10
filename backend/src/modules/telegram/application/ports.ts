import type { TelegramProposal, TelegramStatementSink } from "./public.ts";

export type QueueName = "telegram_outbox" | "telegram_vacancies";

export interface Roster {
  readonly members: { readonly id?: unknown; readonly name?: unknown }[];
}

export interface Catalog {
  readonly dungeons: { readonly id?: unknown; readonly name?: unknown }[];
}

export interface GameData {
  load(): Promise<{ roster: Roster; catalog: Catalog }>;
}

export interface BotApi {
  call(botToken: string, method: string, body: Record<string, unknown>): Promise<unknown>;
}

export interface DrainReadiness {
  readonly has_work: number;
  readonly ready: number;
}

export interface ControlRow {
  readonly id: number;
  readonly lease_token: string | null;
  readonly lease_until: number;
  readonly next_at: number;
  readonly paused: number;
  readonly config_hash: string | null;
  readonly bot_id: number | null;
}

export interface QueueJob {
  readonly proposal_id: string;
  readonly version: number;
  readonly delivered_version: number;
  readonly state: string;
  readonly next_at: number;
  readonly attempts: number;
  readonly message_id: number | null;
  readonly chat_id: string | null;
  readonly bot_id: number | null;
  readonly last_error: string | null;
  readonly updated_at: string;
  readonly parent_id?: string;
  readonly seat?: number;
  readonly obsolete?: number;
}

export interface ClaimInput {
  readonly job: QueueJob;
  readonly chatId: string;
  readonly botId: number | null;
  readonly revision: number;
  readonly token: string;
}

export interface AcknowledgeInput {
  readonly job: QueueJob;
  readonly messageId: number;
  readonly token: string;
}

export interface FailureRecord {
  readonly job: QueueJob;
  readonly attempted: boolean;
  readonly state: string;
  readonly delayMs: number;
  readonly refund: number;
  readonly diagnostic: string;
  readonly token: string;
}

export interface BlockedPause {
  readonly job: QueueJob;
  readonly diagnostic: string;
  readonly token: string;
}

export interface NewInstance {
  readonly id: string;
  readonly slot: string | undefined;
  readonly now: string;
}

export interface QueuedAnnouncement {
  readonly slot: string | undefined;
  readonly state: string;
  readonly now: string;
}

export interface QueuedVacancy {
  readonly id: string;
  readonly slot: string | undefined;
  readonly participantId: string;
  readonly state: string;
  readonly now: string;
}

export interface TelegramRepository {
  retireCurrentInstance(sink: TelegramStatementSink, slot: string | undefined): void;
  createInstance(sink: TelegramStatementSink, instance: NewInstance): void;
  refreshInstance(sink: TelegramStatementSink, slot: string | undefined, now: string): void;
  queueAnnouncement(sink: TelegramStatementSink, announcement: QueuedAnnouncement): void;
  retireVacancies(sink: TelegramStatementSink, slot: string | undefined, participantId: string): void;
  queueVacancy(sink: TelegramStatementSink, vacancy: QueuedVacancy): void;
  readProposal(id: string): Promise<TelegramProposal | null>;
  readiness(): Promise<DrainReadiness | null>;
  acquireLease(token: string): Promise<ControlRow | null>;
  classifyInterrupted(queue: QueueName, token: string): Promise<void>;
  nextAnnouncement(token: string): Promise<QueueJob | null>;
  nextVacancy(token: string): Promise<QueueJob | null>;
  suppress(queue: QueueName, job: QueueJob, token: string): Promise<boolean>;
  claim(queue: QueueName, input: ClaimInput): Promise<boolean>;
  acknowledge(queue: QueueName, input: AcknowledgeInput): Promise<boolean>;
  storeConfiguration(hash: string, botId: unknown, token: string): Promise<boolean>;
  failControl(paused: number, delayMs: number, token: string): Promise<boolean>;
  delayQueue(delayMs: number, token: string): Promise<boolean>;
  recordFailure(queue: QueueName, failure: FailureRecord): Promise<{ state: string; version: number } | null>;
  pauseResumed(token: string): Promise<boolean>;
  pauseBlocked(queue: QueueName, pause: BlockedPause): Promise<boolean>;
  releaseLease(token: string): Promise<void>;
  deleteExpired(cutoff: string): Promise<void>;
}
