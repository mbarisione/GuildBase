import { DAY_MS } from "../../../shared/domain/constants.ts";
import { isCollectedSnapshotName } from "../domain/snapshot.ts";
import type { CollectionDeps } from "./ports.ts";

export async function snapshotResponse(
  { config, repository, sha256Hex }: Pick<CollectionDeps, "config" | "repository" | "sha256Hex">,
  name: string,
  headers?: Headers,
): Promise<Response | null> {
  if (config.COLLECTION_ENABLED !== "true" || config.GUILDBASE_ENV !== "test" || !isCollectedSnapshotName(name))
    return null;
  const body = await repository.snapshot(name);
  if (body === null) return null;
  const etag = '"' + (await sha256Hex(body)) + '"';
  const unchanged = headers?.get("If-None-Match") === etag;
  return new Response(unchanged ? null : body, {
    status: unchanged ? 304 : 200,
    headers: { "Content-Type": "application/json; charset=utf-8", ETag: etag },
  });
}

export async function publishedVersion({
  config,
  repository,
}: Pick<CollectionDeps, "config" | "repository">): Promise<string | null> {
  if (config.COLLECTION_ENABLED !== "true" || config.GUILDBASE_ENV === "test") return null;
  const job = await repository.current();
  return job?.observed_at || null;
}

export async function cleanup(
  { config, repository }: Pick<CollectionDeps, "config" | "repository">,
  now: Date = new Date(),
): Promise<void> {
  if (config.COLLECTION_ENABLED !== "true") return;
  await repository.cleanup(new Date(now.getTime() - 30 * DAY_MS).toISOString());
}
