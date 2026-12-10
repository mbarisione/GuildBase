// Portable Windows/Linux runner for the existing fixture-only backend suite.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const files = fs
  .readdirSync(new URL("../tests/", import.meta.url))
  .filter((name) => name.endsWith(".test.mjs"))
  .sort()
  .map((name) => "tests/" + name);
files.push("tests/collection-ui.test.cjs");
const env = { ...process.env };
if (process.argv.includes("--bundle")) env.GUILDBASE_WORKER_MODULE = "../backend/dist/server/index.js";
else delete env.GUILDBASE_WORKER_MODULE;
const flags = process.argv.includes("--bundle") ? ["--experimental-vm-modules"] : [];
const result = spawnSync(process.execPath, [...flags, "--test", ...files], { cwd: root, env, stdio: "inherit" });
if (result.error) {
  console.error("Backend test runner could not start.");
  process.exitCode = 1;
} else process.exitCode = result.status ?? 1;
