import { build } from "esbuild";
// Standalone Worker bundle from the same import graph used by source tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(fileURLToPath(import.meta.url)),
  out = path.join(root, "dist/server");
fs.mkdirSync(out, { recursive: true });
// Browser platform rejects Node built-ins; all application and JOSE imports
// are resolved by esbuild rather than rewritten or manually ordered here.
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
