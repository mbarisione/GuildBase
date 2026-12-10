export type DrainPhase = "preflight" | "source" | "claim" | "delivery";

const BLOCKING_REASONS: readonly string[] = [
  "permission_denied",
  "chat_not_authorized",
  "destination_changed",
  "message_missing",
  "request_rejected",
  "message_binding_conflict",
  "app_not_configured",
];
const NEVER_AMBIGUOUS: readonly string[] = ["rate_limited", "permission_denied", "request_rejected"];
const MAX_ATTEMPTS = 8;

export const PAUSING_REASONS: readonly string[] = ["permission_denied", "chat_not_authorized"];

export interface FailureInput {
  readonly error: { readonly reason?: string; readonly retry?: number } | null | undefined;
  readonly attempted: boolean;
  readonly method: string | null;
  readonly phase: DrainPhase;
  readonly job: { readonly attempts: number; readonly last_error: string | null } | null;
}

export interface FailurePlan {
  readonly reason: string;
  readonly state: string;
  readonly delay: number;
  readonly failures: number;
  readonly preparation: boolean;
}

interface PreviousDiagnostic {
  readonly stage?: unknown;
  readonly retry_count?: unknown;
}

function previousDiagnostic(lastError: string | null | undefined): PreviousDiagnostic | null | undefined {
  try {
    return JSON.parse(lastError || "null") as PreviousDiagnostic | null;
  } catch {
    return undefined;
  }
}

export function planFailure({ error, attempted, method, phase, job }: FailureInput): FailurePlan {
  const reason =
    error?.reason ||
    (attempted ? "delivery_unconfirmed" : phase === "source" ? "source_unavailable" : "preparation_failed");
  const previous = previousDiagnostic(job?.last_error);
  const count = previous?.retry_count;
  const failures =
    previous?.stage === phase && typeof count === "number" && Number.isSafeInteger(count)
      ? Math.min(20, Math.max(0, count) + 1)
      : 1;
  const preparation = phase === "source" || phase === "preflight";
  let state = "pending";
  let delay = Math.min(3600, 30 * 2 ** Math.min(7, (preparation ? failures : (job?.attempts || 0) + 1) - 1));
  if (BLOCKING_REASONS.includes(reason)) state = "blocked";
  if (attempted && method === "sendMessage" && !NEVER_AMBIGUOUS.includes(reason)) state = "ambiguous";
  if (reason === "rate_limited") delay = error?.retry as number;
  if (job && attempted && reason !== "rate_limited" && job.attempts + 1 >= MAX_ATTEMPTS && state === "pending")
    state = "blocked";
  return { reason, state, delay, failures, preparation };
}
