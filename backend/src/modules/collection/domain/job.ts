export const GITHUB_REPOSITORY = "mbarisione/GuildBase";

export interface CollectionJobRow {
  readonly id: number;
  readonly request_id: string;
  readonly run_id: string | null;
  readonly state: "queued" | "running" | "succeeded" | "failed";
  readonly requested_at: string;
  readonly lease_until: number;
  readonly observed_at: string | null;
  readonly finished_at: string | null;
  readonly error: string;
  readonly retry_at: number;
}

export interface PublicJob {
  readonly request_id: string;
  readonly run_id: string | null;
  readonly state: CollectionJobRow["state"];
  readonly requested_at: string;
  readonly observed_at: string | null;
  readonly finished_at: string | null;
  readonly error: string;
}

export function publicJob(job: CollectionJobRow | null): PublicJob | null {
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
