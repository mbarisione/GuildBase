// Standalone Worker bundle using only this repository's reviewed static modules.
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
const source = [
  definitions("config.mjs"),
  definitions("auction-config.mjs"),
  wrapped("Auction", "auction.mjs", ["./config.mjs", "./account.mjs", "./auction-config.mjs"]),
  definitions("calendar.mjs"),
  definitions("organizer.mjs"),
  wrapped("Accounts", "account.mjs", ["./config.mjs"]),
  wrapped("Collection", "collection.mjs", ["./config.mjs", "./account.mjs"]),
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
const module = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
if (
  typeof module.default?.fetch !== "function" ||
  typeof module.handle !== "function" ||
  typeof module.cleanup !== "function"
)
  throw Error("Worker exports missing");
fs.writeFileSync(path.join(out, "index.js"), source);
console.log("Shared Worker ESM bundle valid");
