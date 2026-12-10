import { AppError } from "../../../shared/domain/app-error.ts";
import type { AccountActor, AccountMe } from "../../accounts/application/public.ts";
import type { ProposalStatus, TelegramProposal } from "../../telegram/application/public.ts";
import { VERIFIED_CHARACTER_REQUIRED } from "../../../shared/domain/messages.ts";
import { PROPOSAL_EXPIRED } from "../domain/messages.ts";
import type { BookingDeps, ParticipantDirectory } from "./ports.ts";

export interface ProposalView {
  status: ProposalStatus;
  proposal: TelegramProposal;
}

export async function readProposalView(
  deps: Pick<BookingDeps, "accounts" | "telegram">,
  actor: AccountActor,
  proposalId: string,
  now: Date,
): Promise<ProposalView> {
  await deps.accounts.refreshOwnership(actor, now);
  if (!(await deps.accounts.owned(actor, now)).length) throw new AppError(403, VERIFIED_CHARACTER_REQUIRED);
  const proposal = await deps.telegram.readProposal(proposalId);
  if (!proposal) throw new AppError(404, PROPOSAL_EXPIRED);
  return { status: deps.telegram.status(proposal, now), proposal };
}

export const readParticipants = (deps: Pick<BookingDeps, "repository">): Promise<ParticipantDirectory> =>
  deps.repository.participantDirectory();

export async function readAdminRoster(
  deps: Pick<BookingDeps, "publication">,
): Promise<{ members: { id: string; name: string | undefined }[] }> {
  const { members } = await deps.publication.roster();
  return { members: members.map((member) => ({ id: String(member.id), name: member.name })) };
}

export const readMe = (deps: Pick<BookingDeps, "accounts">, actor: AccountActor, now: Date): Promise<AccountMe> =>
  deps.accounts.me(actor, now);
