// Collection request/join policy. No HTTP, platform bindings, SQL or network.
export type CollectionState = "queued" | "running" | "succeeded" | "failed";
export interface CollectionRun {
  readonly request_id: string;
  readonly run_id: string | null;
  readonly state: CollectionState;
  readonly requested_at: string;
  readonly observed_at: string | null;
  readonly finished_at: string | null;
  readonly error: string;
  readonly retry_at: number;
}
export type PublicCollectionRun = Omit<CollectionRun, "retry_at">;
export interface CollectionRunStore {
  expire(): Promise<void>;
  // Classify expiry and read current state together in the persistence adapter.
  expireAndRead(): Promise<CollectionRun | null>;
  current(): Promise<CollectionRun | null>;
  // Must atomically enforce active lease/retry eligibility and preserve receipts.
  tryCreate(runId: string | null): Promise<CollectionRun | null>;
  // Must compare request identity, queued state, absent runner and live lease.
  tryClaim(requestId: string, runId: string): Promise<CollectionRun | null>;
}
export interface CollectionDispatcher {
  readonly available: boolean;
  // Adapter contains provider failures and guarded failure persistence. It also
  // decides whether to await delivery or register the existing background task.
  start(run: CollectionRun): Promise<void>;
}
export interface CollectionCoordinationPorts {
  readonly runs: CollectionRunStore;
  readonly now: () => number;
  readonly dispatcher?: CollectionDispatcher;
}
export interface ManualCollectionRequest {
  readonly kind: "manual";
}
export interface WorkflowCollectionRequest {
  readonly kind: "workflow";
  readonly runId: string;
  readonly requested: string | null;
  readonly createdAt: string | null;
}
export interface ManualCollectionResult {
  readonly job: PublicCollectionRun | null;
  readonly shared: boolean;
}
export interface WorkflowCollectionResult {
  readonly collect: boolean;
  readonly job?: PublicCollectionRun | null;
}
export class CollectionCoordinationError extends Error {
  readonly reason: "dispatch_unconfigured" | "retry_later";
  constructor(reason: "dispatch_unconfigured" | "retry_later", message: string) {
    super(message);
    this.name = "CollectionCoordinationError";
    this.reason = reason;
  }
}
// Shared read model only; completion/publication remain outside this use case.
export function publicJob(job: CollectionRun | null | undefined): PublicCollectionRun | null {
  return job
    ? {
        request_id: job.request_id,
        run_id: job.run_id,
        state: job.state,
        requested_at: job.requested_at,
        observed_at: job.observed_at,
        finished_at: job.finished_at,
        error: job.error,
      }
    : null;
}
export function coordinateCollection(
  command: ManualCollectionRequest,
  ports: CollectionCoordinationPorts,
): Promise<ManualCollectionResult>;
export function coordinateCollection(
  command: WorkflowCollectionRequest,
  ports: CollectionCoordinationPorts,
): Promise<WorkflowCollectionResult>;
export async function coordinateCollection(
  command: ManualCollectionRequest | WorkflowCollectionRequest,
  ports: CollectionCoordinationPorts,
): Promise<ManualCollectionResult | WorkflowCollectionResult> {
  const { runs } = ports;
  if (command.kind === "manual") {
    const dispatcher = ports.dispatcher;
    if (!dispatcher?.available)
      throw new CollectionCoordinationError("dispatch_unconfigured", "Avvio raccolta non configurato.");
    await runs.expire();
    const won = await runs.tryCreate(null),
      job = won || (await runs.current());
    if (!won && job && job.retry_at > ports.now()) throw new CollectionCoordinationError("retry_later", job.error);
    if (won) await dispatcher.start(won);
    return { job: publicJob(won || job), shared: !won };
  }
  let job = await runs.expireAndRead();
  const { runId, requested, createdAt } = command;
  if (
    !requested &&
    job?.finished_at &&
    Number.isFinite(Date.parse(createdAt ?? "")) &&
    Date.parse(createdAt ?? "") <= Date.parse(job.finished_at)
  )
    return { collect: false, job: publicJob(job) };
  if (requested && job?.request_id !== requested) return { collect: false, job: publicJob(job) };
  if (!requested && (!job || !["queued", "running"].includes(job.state))) {
    const won = await runs.tryCreate(runId);
    if (won) return { collect: true, job: publicJob(won) };
    job = await runs.current();
  }
  if (!job) return { collect: false };
  if (job.state === "running") return { collect: false, job: publicJob(job) };
  if (job.state !== "queued") return { collect: false, job: publicJob(job) };
  const changed = await runs.tryClaim(job.request_id, runId);
  return { collect: !!changed, job: publicJob(changed || (await runs.current())) };
}
