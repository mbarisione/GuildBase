const GAME_DATA = ["/data/site.json", "/data/dashboard.json", "/data/players.json", "/data/dungeons.json"];
const CRAFTABLES = /^\/data\/craftables\.[a-f0-9]{12}\.json$/;
const REFERENCE_DATA = /^\/data\/reference\/(?:profession-\d+|dungeon-[a-z0-9-]+)\.[a-f0-9]{12}\.json$/;
const REFERENCE_LICENSE =
  /^\/data\/reference\/license-(?:libprofessiondb|allthethings|everythingquests|norgannondb|eglink|wowsimsforever|classicitems)\.[a-f0-9]{12}\.txt$/;
const GAME_IMAGES =
  /^\/assets\/game\/(?:class-\d+|profession-\d+|race-\d+-(?:male|female)|item-(?:2838|2850|3486|11287|4470|2841|10938|2880|3466))\.jpg$/;
const STATIC_FILES = [
  "/",
  "/index.html",
  "/app.js",
  "/growth.js",
  "/guides.js",
  "/data/catalog.json",
  "/styles.css",
  "/favicon.svg",
  "/service.json",
  "/logo-light.svg",
  "/logo-dark.svg",
  "/icon-180.png",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest",
];
const ASSET_VERSION = /^[a-f0-9]{12}$/;

export const APP_PREFIX = "/app/";
export const SERVICE_PATH = "/service.json";
export const PRIVATE_CACHE = "no-store";
export const REVALIDATE_CACHE = "public, no-cache";
export const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

export const isGameData = (path: string): boolean => GAME_DATA.includes(path) || CRAFTABLES.test(path);
export const isCraftables = (path: string): boolean => CRAFTABLES.test(path);
export const isReferenceAsset = (path: string): boolean => REFERENCE_DATA.test(path) || REFERENCE_LICENSE.test(path);

export const isServedAsset = (path: string): boolean =>
  isReferenceAsset(path) || STATIC_FILES.includes(path) || GAME_IMAGES.test(path);

export const gameDataCacheControl = (path: string): string => (isCraftables(path) ? IMMUTABLE_CACHE : REVALIDATE_CACHE);

export function assetCacheControl(path: string, version: string | null): string {
  if (path === "/" || path === "/index.html") return PRIVATE_CACHE;
  return isReferenceAsset(path) || ASSET_VERSION.test(version || "") ? IMMUTABLE_CACHE : REVALIDATE_CACHE;
}
