import { departureExpiry } from "../../calendar/application/public.ts";
import type { ProposalStatus, TelegramProposal } from "./public.ts";

export function proposalStatus(proposal: TelegramProposal | null, now: Date = new Date()): ProposalStatus {
  return !proposal
    ? "expired"
    : proposal.cancelled || !proposal.is_current
      ? "cancelled"
      : Date.parse(proposal.expires_at || departureExpiry(proposal.starts_at)) <= now.getTime()
        ? "expired"
        : "active";
}
