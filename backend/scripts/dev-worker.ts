import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("../", import.meta.url));
const root = path.resolve(backend, "..");
const wrangler = path.join(root, "node_modules", ".bin", "wrangler");
const config = path.join(backend, "wrangler.dev.jsonc");

fs.mkdirSync(path.join(root, "dist"), { recursive: true });

const migrate = spawnSync(wrangler, ["d1", "migrations", "apply", "DB", "--local", "--config", config], {
  cwd: backend,
  stdio: "inherit",
});
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

const dev = spawn(
  wrangler,
  ["dev", "--config", config, "--port", process.env.PORT ?? "8787", ...process.argv.slice(2)],
  {
    cwd: backend,
    stdio: "inherit",
  },
);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => dev.kill(signal));
dev.on("exit", (code) => process.exit(code ?? 0));
