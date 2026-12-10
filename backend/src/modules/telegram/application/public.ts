import type { StatementCollector } from "../../../shared/application/atomic-command.ts";

export type ProposalStatus = "active" | "cancelled" | "expired";

export type ParticipantRole = "tank" | "healer" | "dps";

export interface TelegramParticipant {
  participant_id: string;
  nickname: string;
  character_id: string;
  role: ParticipantRole;
  confirmed_revision: number;
}

export interface TelegramProposal {
  id: string;
  proposal_id: string;
  slot: string;
  starts_at: string;
  dungeon_id: string;
  creator_id: string;
  revision: number;
  cancelled: number;
  is_current: number;
  created_at: string;
  updated_at: string;
  departure_day: string | null;
  suggested_time: string | null;
  enrollment_closed: number | null;
  expires_at: string | null;
  participants: TelegramParticipant[];
}

export interface TelegramActor {
  id: string;
}

export interface TelegramCommandBody {
  slot?: string;
}

export type TelegramStatementSink = Pick<StatementCollector, "mutate">;

export interface TelegramApi {
  configured(): boolean;
  enqueue(sink: TelegramStatementSink, actor: TelegramActor, body: TelegramCommandBody, path: string, now: Date): void;
  enqueueWithdrawal(sink: TelegramStatementSink, actor: TelegramActor, body: TelegramCommandBody, now: Date): void;
  readProposal(id: string): Promise<TelegramProposal | null>;
  status(proposal: TelegramProposal | null, now?: Date): ProposalStatus;
  drain(now?: Date): Promise<{ state: string }>;
  cleanup(now: Date): Promise<void>;
}
