import { build, type BuildOptions } from "esbuild";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

const common: BuildOptions = {
  absWorkingDir: root,
  bundle: true,
  format: "esm",
  sourcemap: false,
  legalComments: "none",
  logLevel: "info",
};

const neutral: BuildOptions = {
  ...common,
  platform: "neutral",
  target: "es2022",
  mainFields: ["module", "main"],
  conditions: ["workerd", "worker", "browser"],
  external: ["cloudflare:*"],
};

const targets: Readonly<Record<string, BuildOptions>> = {
  worker: { ...neutral, entryPoints: ["src/platform/workers/index.ts"], outfile: "dist/worker/index.js" },
  "test-worker": { ...neutral, entryPoints: ["src/testing/legacy/worker.ts"], outfile: "dist/test-worker/index.js" },
  node: {
    ...common,
    platform: "node",
    target: "node24",
    entryPoints: ["src/platform/node/main.ts", "src/platform/node/migrate.ts"],
    outdir: "dist/node",
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module";const require = __createRequire(import.meta.url);',
    },
  },
};

const name = process.argv[2] ?? "";
const options = targets[name];
if (!options) {
  console.error(`Usage: bundle.ts <${Object.keys(targets).join("|")}>`);
  process.exit(2);
}
await build(options);
