import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { handle } from "./worker.mjs";
import { localDB } from "./local-db.mjs";
import Auction from "./auction.mjs";
import Telegram from "./telegram.mjs";
const dir = path.resolve("state/shared");
const assetsRoot = path.resolve("dist");
fs.mkdirSync(dir, { recursive: true });
if (!process.env.GUILDBASE_ORGANIZER_KEY || process.env.GUILDBASE_ORGANIZER_KEY.length < 32)
  throw Error("Set GUILDBASE_ORGANIZER_KEY to a private random value of at least 32 characters.");
const env = {
  DB: localDB(path.join(dir, "shared.sqlite")),
  ASSETS: {
    fetch: async (assetRequest) => {
      const url = new URL(assetRequest.url);
      const relative = url.pathname.replace(/^\/+/, "") || "index.html";
      const file = path.resolve(assetsRoot, relative);
      if (file !== assetsRoot && !file.startsWith(assetsRoot + path.sep))
        return new Response("Not found", { status: 404 });
      try {
        const body = await fs.promises.readFile(file);
        const type =
          {
            ".css": "text/css; charset=utf-8",
            ".html": "text/html; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".webmanifest": "application/manifest+json",
          }[path.extname(file)] || "application/octet-stream";
        return new Response(body, { headers: { "Content-Type": type } });
      } catch (_) {
        return new Response("Not found", { status: 404 });
      }
    },
  },
  ORGANIZER_KEY: process.env.GUILDBASE_ORGANIZER_KEY,
  BLIZZARD_CLIENT_ID: process.env.BLIZZARD_CLIENT_ID,
  BLIZZARD_CLIENT_SECRET: process.env.BLIZZARD_CLIENT_SECRET,
  BNET_TOKEN_KEY: process.env.BNET_TOKEN_KEY,
  TELEGRAM_ENABLED: process.env.TELEGRAM_ENABLED,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
  TELEGRAM_CHAT_TYPE: process.env.TELEGRAM_CHAT_TYPE,
  ALLOWED_ORIGINS: process.env.GUILDBASE_ALLOWED_ORIGINS || "http://127.0.0.1:8080,http://localhost:8080",
  ROSTER_URL: process.env.GUILDBASE_ROSTER_URL || "http://127.0.0.1:8080/data/site.json",
  CATALOG_URL: process.env.GUILDBASE_CATALOG_URL || "http://127.0.0.1:8080/data/dungeons.json",
};
const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = new Request(`http://${req.headers.host || "127.0.0.1:8787"}${req.url}`, {
      method: req.method,
      headers: req.headers,
      ...(!["GET", "HEAD"].includes(req.method) ? { body: Buffer.concat(chunks) } : {}),
    });
    const response = await handle(request, env);
    if (response.ok && req.method === "POST" && Telegram.configured(env)) Telegram.drain(env).catch(() => {});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (_) {
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end('{"error":"Servizio temporaneamente non disponibile."}');
  }
});
async function runScheduledWork() {
  if (!Telegram.configured(env)) return;
  await Auction.checkWatches(env);
  for (let i = 0; i < 20; i++) {
    const result = await Telegram.drainAuctionAlerts(env);
    if (result.state === "failed") console.error("Telegram auction alert delivery failed; it will be retried.");
    if (result.state !== "sent") break;
  }
  await Telegram.drain(env);
}
console.log(`Telegram alerts: ${Telegram.configured(env) ? "enabled" : "disabled or incomplete configuration"}`);
setTimeout(() => runScheduledWork().catch(() => {}), 0);
setInterval(() => runScheduledWork().catch(() => {}), 60_000);
server.listen(8787, "127.0.0.1", () =>
  console.log("Shared local API: http://127.0.0.1:8787 (SQLite in ignored state/shared)"),
);
