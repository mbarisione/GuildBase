import { build } from "esbuild";
// Standalone Worker bundle: reviewed repository modules plus pinned JOSE ESM.
// Recognize formatted static imports; fail closed on an unexpected dependency.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(fileURLToPath(import.meta.url)),
  out = path.join(root, "dist/server");
fs.mkdirSync(out, { recursive: true });
function read(name, dependencies = []) {
  const found = [];
  const source = fs
    .readFileSync(path.join(root, name), "utf8")
    .replace(/^import\s+[\s\S]*?\s+from\s+['"]([^'"]+)['"]\s*;/gm, (_statement, dependency) => {
      found.push(dependency);
      return "";
    });
  if (found.length !== dependencies.length || found.some((d) => !dependencies.includes(d)))
    throw Error("Unexpected bundle dependency: " + name);
  return source;
}
function definitions(name) {
  return read(name).replace(/\bexport\s+(?=(?:async\s+)?function\b|const\b)/g, "");
}
function wrapped(symbol, name, dependencies = []) {
  const source = read(name, dependencies);
  if (!/^export\s+default\s*\{/m.test(source)) throw Error("Unexpected default export: " + name);
  return "const " + symbol + "=(()=>{\n" + source.replace(/^export\s+default\s*\{/m, "return {") + "\n})();";
}
const assembled = [
  'import { coordinateCollection, CollectionCoordinationError, publicJob } from "./collection-coordination.mts";',
  'import { pipelineIdentity, readPipelineBody } from "./collection-callback.mts";',
  'import { backendConfig, rosterURL, allowedOrigins, accountConfigured, telegramConfigured, telegramAppURL, DEFAULT_APP_URL } from "./config.mjs";',
  definitions("auction-config.mjs"),
  wrapped("Auction", "auction.mjs", ["./config.mjs", "./account.mjs", "./auction-config.mjs"]),
  definitions("calendar.mjs"),
  definitions("organizer.mjs"),
  wrapped("Accounts", "account.mjs", ["./config.mjs"]),
  wrapped("Collection", "collection.mjs", [
    "./collection-coordination.mts",
    "./collection-callback.mts",
    "./config.mjs",
    "./account.mjs",
  ]),
  wrapped("Telegram", "telegram.mjs", ["./config.mjs", "./calendar.mjs"]),
  read("worker.mjs", [
    "./config.mjs",
    "./collection.mjs",
    "./calendar.mjs",
    "./organizer.mjs",
    "./account.mjs",
    "./auction.mjs",
    "./telegram.mjs",
  ]),
].join("\n");
// Browser platform forbids implicit Node built-ins; JOSE uses Web Crypto. Keep
// existing assembly/dependency guards and exports, bundle only for distribution.
const result = await build({
  stdin: { contents: assembled, resolveDir: root, sourcefile: "assembled-worker.mjs", loader: "js" },
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  write: false,
  legalComments: "eof",
  metafile: true,
});
if (Object.values(result.metafile.outputs).some((output) => output.imports.length))
  throw Error("Worker bundle has external imports");
const joseLicense = fs.readFileSync(path.join(root, "../node_modules/jose/LICENSE.md"), "utf8");
const joseVersion = JSON.parse(fs.readFileSync(path.join(root, "../node_modules/jose/package.json"), "utf8")).version;
const source = result.outputFiles[0].text + "\n/*! jose " + joseVersion + "\n" + joseLicense + "\n*/\n";
const module = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
if (
  typeof module.default?.fetch !== "function" ||
  typeof module.handle !== "function" ||
  typeof module.cleanup !== "function"
)
  throw Error("Worker exports missing");
fs.writeFileSync(path.join(out, "index.js"), source);
console.log("Shared Worker ESM bundle valid");
