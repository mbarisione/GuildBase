import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assetCacheControl,
  gameDataCacheControl,
  isCraftables,
  isGameData,
  isReferenceAsset,
  isServedAsset,
} from "./app-paths.ts";

test("only the four game data files and hashed craftables are game data", () => {
  for (const path of ["/data/site.json", "/data/dashboard.json", "/data/players.json", "/data/dungeons.json"])
    assert.equal(isGameData(path), true, path);
  assert.equal(isGameData("/data/craftables.0123456789ab.json"), true);
  for (const path of [
    "/data/catalog.json",
    "/data/craftables.0123456789a.json",
    "/data/craftables.0123456789AB.json",
    "/data/site.json/",
  ])
    assert.equal(isGameData(path), false, path);
  assert.equal(isCraftables("/data/craftables.0123456789ab.json"), true);
  assert.equal(isCraftables("/data/site.json"), false);
});

test("reference assets need a twelve hex digit hash and a known family", () => {
  for (const path of [
    "/data/reference/profession-171.0123456789ab.json",
    "/data/reference/dungeon-ara-kara.0123456789ab.json",
    "/data/reference/license-eglink.0123456789ab.txt",
  ])
    assert.equal(isReferenceAsset(path), true, path);
  for (const path of [
    "/data/reference/profession-171.json",
    "/data/reference/dungeon-Ara.0123456789ab.json",
    "/data/reference/license-unknown.0123456789ab.txt",
    "/data/reference/license-eglink.0123456789ab.json",
  ])
    assert.equal(isReferenceAsset(path), false, path);
});

test("the served asset allowlist is exact", () => {
  for (const path of [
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
    "/assets/game/class-3.jpg",
    "/assets/game/race-1-female.jpg",
    "/assets/game/item-2838.jpg",
  ])
    assert.equal(isServedAsset(path), true, path);
  for (const path of [
    "/secret.js",
    "/index.html/",
    "/assets/game/item-1.jpg",
    "/assets/game/class-x.jpg",
    "/assets/game/race-1-other.jpg",
    "/data/site.json",
    "/APP.JS",
  ])
    assert.equal(isServedAsset(path), false, path);
});

test("game data revalidates except immutable craftables", () => {
  assert.equal(gameDataCacheControl("/data/site.json"), "public, no-cache");
  assert.equal(gameDataCacheControl("/data/craftables.0123456789ab.json"), "public, max-age=31536000, immutable");
});

test("assets are never cached for the shell, immutable when versioned or hashed, otherwise revalidated", () => {
  assert.equal(assetCacheControl("/", null), "no-store");
  assert.equal(assetCacheControl("/index.html", "0123456789ab"), "no-store");
  assert.equal(assetCacheControl("/app.js", null), "public, no-cache");
  assert.equal(assetCacheControl("/app.js", "short"), "public, no-cache");
  assert.equal(assetCacheControl("/app.js", "0123456789ab"), "public, max-age=31536000, immutable");
  assert.equal(assetCacheControl("/app.js", "0123456789abc"), "public, no-cache");
  assert.equal(
    assetCacheControl("/data/reference/profession-1.0123456789ab.json", null),
    "public, max-age=31536000, immutable",
  );
});
