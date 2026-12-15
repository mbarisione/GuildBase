import { build } from "esbuild";
// Node runs this build; Cloudflare workerd runs the resulting standalone ESM.
// Resolve the same real module graph exercised by source tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(fileURLToPath(import.meta.url)),
  out = path.join(root, "dist/server");
fs.mkdirSync(out, { recursive: true });
// workerd provides Web APIs/Web Crypto, not a Node runtime. The browser resolver
// selects compatible dependency exports and rejects Node built-ins; this is not
// a browser page bundle. No Node compatibility shim is shipped.
const result = await build({
  entryPoints: [path.join(root, "worker.mjs")],
  outfile: path.join(out, "index.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  write: false,
  legalComments: "eof",
  metafile: true,
});
if (result.outputFiles.length !== 1) throw Error("Worker bundle must be a single file");
if (Object.values(result.metafile.outputs).some((output) => output.imports.length))
  throw Error("Worker bundle has external imports");
const joseLicense = fs.readFileSync(path.join(root, "../node_modules/jose/LICENSE.md"), "utf8");
const joseVersion = JSON.parse(fs.readFileSync(path.join(root, "../node_modules/jose/package.json"), "utf8")).version;
const source = result.outputFiles[0].text + "\n/*! jose " + joseVersion + "\n" + joseLicense + "\n*/\n";
const module = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
if (
  typeof module.default?.fetch !== "function" ||
  typeof module.default?.scheduled !== "function" ||
  typeof module.handle !== "function" ||
  typeof module.cleanup !== "function"
)
  throw Error("Worker exports missing");
fs.writeFileSync(path.join(out, "index.js"), source);
console.log("Shared Worker ESM bundle valid");
