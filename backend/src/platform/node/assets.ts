import fs from "node:fs";
import path from "node:path";
import type { AssetStore } from "../../shared/application/assets.ts";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webmanifest": "application/manifest+json",
};

export function resolveAssetPath(root: string, pathname: string): string | null {
  const relative = pathname.replace(/^\/+/, "") || "index.html";
  const file = path.resolve(root, relative);
  return file === root || file.startsWith(root + path.sep) ? file : null;
}

export function createFilesystemAssetStore(directory: string): AssetStore {
  const root = path.resolve(directory);
  return {
    async fetch(request) {
      const file = resolveAssetPath(root, new URL(request.url).pathname);
      if (!file) return new Response("Not found", { status: 404 });
      try {
        const body = await fs.promises.readFile(file);
        const type = CONTENT_TYPES[path.extname(file)] || "application/octet-stream";
        return new Response(body, { headers: { "Content-Type": type } });
      } catch {
        return new Response("Not found", { status: 404 });
      }
    },
  };
}
