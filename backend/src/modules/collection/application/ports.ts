import type { BackgroundTasks } from "../../../shared/application/background.ts";
import type { HttpClient } from "../../../shared/application/http-client.ts";
import type { JsonWebKeyData, JwksSource } from "../../../shared/application/jwks.ts";
import type { Config } from "../../../shared/config.ts";
import type { CollectionJobRow } from "../domain/job.ts";
import type { Snapshot } from "../domain/snapshot.ts";

export interface FinishCommit {
  readonly requestId: string;
  readonly runId: string;
  readonly success: boolean;
  readonly observedAt: string | null;
  readonly snapshots: readonly Snapshot[] | null;
}

export interface CollectionRepository {
  current(): Promise<CollectionJobRow | null>;
  expire(): Promise<void>;
  create(requestId: string, runId: string | null): Promise<CollectionJobRow | null>;
  markDispatchFailed(requestId: string, message: string, delayMs: number): Promise<void>;
  startQueued(runId: string, requestId: string): Promise<CollectionJobRow | null>;
  claimProbe(requestId: string, stamp: string): Promise<boolean>;
  failCompletedRun(requestId: string, runId: string): Promise<void>;
  receipt(requestId: string): Promise<string | null>;
  snapshot(name: string): Promise<string | null>;
  commitFinish(commit: FinishCommit): Promise<number>;
  cleanup(cutoff: string): Promise<void>;
}

export type Rs256Verifier = (key: JsonWebKeyData, signature: Uint8Array, data: Uint8Array) => Promise<boolean>;

export type Sha256Hex = (value: string) => Promise<string>;

export interface CollectionDeps {
  readonly config: Config;
  readonly repository: CollectionRepository;
  readonly http: HttpClient;
  readonly jwks: JwksSource;
  readonly verifyRs256: Rs256Verifier;
  readonly sha256Hex: Sha256Hex;
  readonly background: BackgroundTasks | undefined;
}
