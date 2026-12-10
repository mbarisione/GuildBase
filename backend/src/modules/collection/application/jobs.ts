import { AppError } from "../../../shared/domain/app-error.ts";
import { GITHUB_REPOSITORY, publicJob, type CollectionJobRow, type PublicJob } from "../domain/job.ts";
import {
  COLLECTION_NOT_ACTIVE,
  COLLECTION_SUPERSEDED,
  dispatchFailed,
  GITHUB_RATE_LIMITED,
  OBSERVATION_INVALID,
  OUTCOME_INVALID,
  PUBLICATION_NOT_VERIFIED,
  REQUEST_ID_INVALID,
  RESULT_NOT_AVAILABLE,
  SNAPSHOT_OUT_OF_BOUNDS,
  SNAPSHOT_UNUSABLE,
  SNAPSHOTS_MISSING,
  START_NOT_CONFIGURED,
} from "../domain/messages.ts";
import { isCollectedSnapshotName, MAX_SNAPSHOT_BYTES, type SitePayload, type Snapshot } from "../domain/snapshot.ts";
import type { CollectionDeps } from "./ports.ts";

const DISPATCH_TIMEOUT_MS = 15_000;
const PROBE_TIMEOUT_MS = 10_000;
const PROBE_AFTER_MS = 90_000;
const MIN_RATE_LIMIT_DELAY_S = 60;
const API = "https://api.github.com/repos/" + GITHUB_REPOSITORY;
const ISOLATED_SITE = "https://mbarisione.github.io/GuildBase/data/site.json";

export interface RefreshResult {
  readonly job: PublicJob | null;
  readonly shared: boolean;
}

export interface ClaimResult {
  readonly collect: boolean;
  readonly job?: PublicJob | null;
}

export interface FinishResult {
  readonly job: PublicJob | null;
}

export interface FinishBody {
  readonly request_id?: unknown;
  readonly success?: unknown;
  readonly observed_at?: string;
  readonly snapshots?: Snapshot[];
}

type Dispatcher = Pick<CollectionDeps, "config" | "http" | "repository">;

async function dispatch({ config, http, repository }: Dispatcher, job: CollectionJobRow): Promise<void> {
  try {
    const response = await http(API + "/actions/workflows/update.yml/dispatches", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + config.GITHUB_COLLECTION_TOKEN,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "MAGAZ-collector",
      },
      body: JSON.stringify({
        ref: config.COLLECTION_REF || "main",
        inputs: { target: config.GUILDBASE_ENV === "test" ? "test" : "production", request_id: job.request_id },
      }),
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
    if (!response.ok && response.status < 500) {
      const rate =
        response.status === 429 || (response.status === 403 && response.headers.get("X-RateLimit-Remaining") === "0");
      const delay = rate
        ? Math.max(MIN_RATE_LIMIT_DELAY_S, Number(response.headers.get("Retry-After")) || MIN_RATE_LIMIT_DELAY_S) * 1000
        : 0;
      await repository.markDispatchFailed(
        job.request_id,
        rate ? GITHUB_RATE_LIMITED : dispatchFailed(response.status),
        delay,
      );
    }
  } catch {
    return;
  }
}

export async function requestRefresh(deps: CollectionDeps): Promise<RefreshResult> {
  const { config, repository, background } = deps;
  if (!config.GITHUB_COLLECTION_TOKEN) throw new AppError(503, START_NOT_CONFIGURED);
  await repository.expire();
  const won = await repository.create(crypto.randomUUID(), null);
  const job = won || (await repository.current());
  if (!won && job && job.retry_at > Date.now()) throw new AppError(503, job.error);
  if (won) {
    const task = dispatch(deps, won);
    if (background) background.waitUntil(task);
    else await task;
  }
  return { job: publicJob(won || job), shared: !won };
}

export async function claim(
  { repository }: Pick<CollectionDeps, "repository">,
  runId: string,
  requested: string | null,
  createdAt: string | null = null,
): Promise<ClaimResult> {
  await repository.expire();
  let job = await repository.current();
  if (
    !requested &&
    job?.finished_at &&
    Number.isFinite(Date.parse(String(createdAt))) &&
    Date.parse(String(createdAt)) <= Date.parse(job.finished_at)
  )
    return { collect: false, job: publicJob(job) };
  if (requested && job?.request_id !== requested) return { collect: false, job: publicJob(job) };
  if (!requested && (!job || (job.state !== "queued" && job.state !== "running"))) {
    const won = await repository.create(crypto.randomUUID(), runId);
    if (won) return { collect: true, job: publicJob(won) };
    job = await repository.current();
  }
  if (!job) return { collect: false };
  if (job.state === "running") return { collect: false, job: publicJob(job) };
  if (job.state !== "queued") return { collect: false, job: publicJob(job) };
  const changed = await repository.startQueued(runId, job.request_id);
  return { collect: !!changed, job: publicJob(changed || (await repository.current())) };
}

function collectedSnapshots(body: FinishBody): Snapshot[] {
  const { snapshots } = body;
  if (!Array.isArray(snapshots) || snapshots.length < 2 || snapshots.length > 3)
    throw new AppError(400, SNAPSHOTS_MISSING);
  const site = snapshots.find((snapshot) => snapshot.name === "site.json");
  const parsed = JSON.parse(site?.body || "null") as SitePayload | null;
  if (
    !parsed?.members?.length ||
    !["ok", "partial"].includes(parsed.scan?.status as string) ||
    parsed.last_success_at !== body.observed_at
  )
    throw new AppError(400, SNAPSHOT_UNUSABLE);
  for (const snapshot of snapshots) {
    if (
      !isCollectedSnapshotName(snapshot.name) ||
      typeof snapshot.body !== "string" ||
      new TextEncoder().encode(snapshot.body).length > MAX_SNAPSHOT_BYTES
    )
      throw new AppError(400, SNAPSHOT_OUT_OF_BOUNDS);
    JSON.parse(snapshot.body);
  }
  return snapshots;
}

async function verifyPublished(
  { http }: Pick<CollectionDeps, "http">,
  job: CollectionJobRow,
  body: FinishBody,
): Promise<void> {
  const response = await http(ISOLATED_SITE + "?collection=" + encodeURIComponent(job.request_id), {
    headers: { "Cache-Control": "no-cache" },
    signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    cf: { cacheTtl: 0 },
  });
  if (!response.ok || ((await response.json()) as SitePayload).last_success_at !== body.observed_at)
    throw new AppError(503, PUBLICATION_NOT_VERIFIED);
}

export async function finish(
  deps: Pick<CollectionDeps, "config" | "http" | "repository">,
  runId: string,
  body: FinishBody,
): Promise<FinishResult> {
  const { config, repository } = deps;
  if (typeof body.success !== "boolean") throw new AppError(400, OUTCOME_INVALID);
  const job = await repository.current();
  if (job?.request_id !== body.request_id) throw new AppError(409, COLLECTION_SUPERSEDED);
  if (!job) throw new Error("No collection job");
  if (job.run_id !== runId) throw new AppError(409, COLLECTION_SUPERSEDED);
  if (job.state === "succeeded") return { job: publicJob(job) };
  let snapshots: Snapshot[] | null = null;
  if (body.success) {
    if (
      !Number.isFinite(Date.parse(String(body.observed_at))) ||
      Date.parse(String(body.observed_at)) < Date.parse(job.requested_at) - 1000
    )
      throw new AppError(400, OBSERVATION_INVALID);
    if (config.GUILDBASE_ENV === "test") snapshots = collectedSnapshots(body);
    else await verifyPublished(deps, job, body);
  }
  const changes = await repository.commitFinish({
    requestId: job.request_id,
    runId,
    success: body.success,
    observedAt: body.success ? (body.observed_at as string) : null,
    snapshots,
  });
  if (changes !== 1) throw new AppError(409, COLLECTION_NOT_ACTIVE);
  return { job: publicJob(await repository.current()) };
}

async function probeRun(
  { config, http, repository }: Pick<CollectionDeps, "config" | "http" | "repository">,
  job: CollectionJobRow,
  runId: string,
): Promise<void> {
  if (!(await repository.claimProbe(job.request_id, String(Date.now())))) return;
  try {
    const response = await http(API + "/actions/runs/" + runId, {
      headers: {
        Authorization: "Bearer " + config.GITHUB_COLLECTION_TOKEN,
        Accept: "application/vnd.github+json",
        "User-Agent": "MAGAZ-collector",
      },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (response.ok) {
      const run = (await response.json()) as { id?: unknown; status?: unknown };
      if (String(run.id) === runId && run.status === "completed")
        await repository.failCompletedRun(job.request_id, runId);
    }
  } catch {
    return;
  }
}

export async function status(
  deps: Pick<CollectionDeps, "config" | "http" | "repository">,
  requestId: string | null = null,
): Promise<FinishResult> {
  const { config, repository } = deps;
  await repository.expire();
  let job = await repository.current();
  if (
    job?.state === "running" &&
    job.run_id &&
    config.GITHUB_COLLECTION_TOKEN &&
    Date.now() - Date.parse(job.requested_at) > PROBE_AFTER_MS
  )
    await probeRun(deps, job, job.run_id);
  job = await repository.current();
  if (!requestId || job?.request_id === requestId) return { job: publicJob(job) };
  if (!/^[a-f0-9-]{36}$/.test(requestId)) throw new AppError(400, REQUEST_ID_INVALID);
  const receipt = await repository.receipt(requestId);
  if (!receipt) throw new AppError(409, RESULT_NOT_AVAILABLE);
  return { job: JSON.parse(receipt) as PublicJob };
}
