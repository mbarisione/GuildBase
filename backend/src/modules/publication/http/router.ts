import type { AssetStore } from "../../../shared/application/assets.ts";
import type { ModuleRouter } from "../../../shared/application/request-context.ts";
import { json } from "../../../shared/http/json.ts";
import type { PublicationApi } from "../application/public.ts";
import {
  APP_PREFIX,
  assetCacheControl,
  gameDataCacheControl,
  isGameData,
  isServedAsset,
  REVALIDATE_CACHE,
  SERVICE_PATH,
} from "../domain/app-paths.ts";
import { ASSETS_UNAVAILABLE, GAME_DATA_UNAVAILABLE, NOT_FOUND } from "./messages.ts";

const APP_ROOT = "/app";
const SOURCE_BASE = "https://mbarisione.github.io/GuildBase";
const CONDITIONAL_HEADERS = ["If-None-Match", "If-Modified-Since"];
const VALIDATORS = ["ETag", "Last-Modified"];

export interface PublicationRouterDeps {
  readonly assets: AssetStore | undefined;
  readonly gameResponse: PublicationApi["gameResponse"];
  readonly sha256Hex: (value: string) => Promise<string>;
}

export function createPublicationRouter({ assets, gameResponse, sha256Hex }: PublicationRouterDeps): ModuleRouter {
  const serviceConfig = async (request: Request): Promise<Response> => {
    const config = { api_url: new URL(request.url).origin, auth_mode: "battlenet" };
    const etag = '"' + (await sha256Hex(JSON.stringify(config))) + '"';
    const headers = { "Cache-Control": REVALIDATE_CACHE, ETag: etag };
    return request.headers.get("If-None-Match") === etag
      ? new Response(null, { status: 304, headers })
      : json(config, 200, headers);
  };

  const gameData = async (path: string, conditional: Headers): Promise<Response> => {
    const name = path.split("/").pop() as string;
    const response = await gameResponse(name, SOURCE_BASE + path, 60, conditional);
    if (!response.ok && response.status !== 304)
      return new Response(GAME_DATA_UNAVAILABLE, { status: 503, headers: { "Cache-Control": "no-store" } });
    const headers = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": gameDataCacheControl(path),
      "X-Content-Type-Options": "nosniff",
    });
    for (const validator of VALIDATORS)
      if (response.headers.has(validator)) headers.set(validator, response.headers.get(validator) as string);
    return new Response(response.body, { status: response.status, headers });
  };

  const staticAsset = async (request: Request, path: string, conditional: Headers): Promise<Response> => {
    if (!isServedAsset(path)) return new Response(NOT_FOUND, { status: 404 });
    if (!assets) return new Response(ASSETS_UNAVAILABLE, { status: 503 });
    const url = new URL(request.url);
    url.pathname = path === "/" ? "/index.html" : path;
    const asset = await assets.fetch(new Request(url, { method: "GET", headers: conditional }));
    const headers = new Headers(asset.headers);
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Frame-Options", "DENY");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Cache-Control", assetCacheControl(path, new URL(request.url).searchParams.get("v")));
    return new Response(asset.body, { status: asset.status, headers });
  };

  return async (request) => {
    const appPath = new URL(request.url).pathname;
    if (appPath === APP_ROOT) return Response.redirect(new URL(APP_PREFIX, request.url).href, 303);
    if (!appPath.startsWith(APP_PREFIX) || request.method !== "GET") return null;
    const path = appPath.slice(4) || "/";
    if (path === SERVICE_PATH) return serviceConfig(request);
    const conditional = new Headers();
    for (const name of CONDITIONAL_HEADERS)
      if (request.headers.has(name)) conditional.set(name, request.headers.get(name) as string);
    return isGameData(path) ? gameData(path, conditional) : staticAsset(request, path, conditional);
  };
}
