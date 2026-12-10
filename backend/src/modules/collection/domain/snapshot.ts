const COLLECTED = /^(site|dashboard)\.json$|^craftables\.[a-f0-9]{12}\.json$/;

export const MAX_SNAPSHOT_BYTES = 1_800_000;
export const MAX_PIPELINE_BODY_CHARS = 5_500_000;
export const SNAPSHOT_KEY_PREFIX = "collection-snapshot:";
export const RESULT_KEY_PREFIX = "collection-result:";
export const PROBE_KEY_PREFIX = "collection-probe:";
export const OBSERVED_KEY = "collection-snapshot:observed";

export const isCollectedSnapshotName = (name: string): boolean => COLLECTED.test(name);

export interface Snapshot {
  readonly name: string;
  readonly body: string;
}

export interface SitePayload {
  readonly members?: { readonly length?: number };
  readonly scan?: { readonly status?: string };
  readonly last_success_at?: unknown;
}
