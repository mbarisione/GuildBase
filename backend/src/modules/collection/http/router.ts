import type { ModuleRouter } from "../../../shared/application/request-context.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { readLimitedText } from "../../../shared/http/body.ts";
import { createRouteTable, route } from "../../../shared/http/routes.ts";
import type { AccountsApi } from "../../accounts/application/public.ts";
import { claim, finish, requestRefresh, status, type FinishBody } from "../application/jobs.ts";
import { pipelineIdentity } from "../application/pipeline-identity.ts";
import type { CollectionDeps } from "../application/ports.ts";
import { METHOD_NOT_SUPPORTED, VERIFIED_CHARACTER_REQUIRED } from "../../../shared/domain/messages.ts";
import { COLLECTION_NOT_CONFIGURED, OPERATION_NOT_AVAILABLE, SNAPSHOT_OUT_OF_BOUNDS } from "../domain/messages.ts";
import { MAX_PIPELINE_BODY_CHARS } from "../domain/snapshot.ts";
import { collectionErrorResponse, collectionJson } from "./envelope.ts";

const COLLECTION_PREFIX = "/collection/";

interface ClaimBody {
  readonly request_id?: string;
  readonly created_at?: string;
}

export function createCollectionRouter(
  deps: CollectionDeps,
  accounts: Pick<AccountsApi, "authorize" | "owned">,
): ModuleRouter {
  const verifiedMember = async (request: Request): Promise<void> => {
    const now = new Date();
    const actor = await accounts.authorize(request, now);
    if (!(await accounts.owned(actor, now)).length) throw new AppError(403, VERIFIED_CHARACTER_REQUIRED);
  };

  const pipeline = async (request: Request, _ctx: unknown, match: RegExpExecArray | null): Promise<Response> => {
    if (request.method !== "POST") throw new AppError(405, METHOD_NOT_SUPPORTED);
    const runId = await pipelineIdentity(deps, request);
    const raw = await readLimitedText(request, MAX_PIPELINE_BODY_CHARS, new AppError(413, SNAPSHOT_OUT_OF_BOUNDS));
    const body = JSON.parse(raw) as ClaimBody & FinishBody;
    const operation = match?.[1];
    if (operation === "claim")
      return collectionJson(await claim(deps, runId, body.request_id || null, body.created_at || null));
    if (operation === "finish") return collectionJson(await finish(deps, runId, body));
    throw new AppError(404, OPERATION_NOT_AVAILABLE);
  };

  const table = createRouteTable([
    route("*", /^\/collection\/pipeline\/(.*)$/, pipeline),
    route("POST", "/collection/refresh", async (request) => {
      await verifiedMember(request);
      return collectionJson(await requestRefresh(deps), 202);
    }),
    route("GET", "/collection/status", async (request) => {
      await verifiedMember(request);
      return collectionJson(await status(deps, new URL(request.url).searchParams.get("request_id")));
    }),
    route("*", /^\/collection\//, async (request) => {
      await verifiedMember(request);
      throw new AppError(405, METHOD_NOT_SUPPORTED);
    }),
  ]);

  return async (request, ctx) => {
    if (!new URL(request.url).pathname.startsWith(COLLECTION_PREFIX)) return null;
    try {
      if (deps.config.COLLECTION_ENABLED !== "true") throw new AppError(503, COLLECTION_NOT_CONFIGURED);
      return await table(request, ctx);
    } catch (error) {
      return collectionErrorResponse(error);
    }
  };
}
