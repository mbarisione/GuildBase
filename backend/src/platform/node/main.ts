import { describeSettings, readNodeSettings } from "./settings.ts";
import { startServer } from "./server.ts";

const DEV_FLAG = "--dev";
const SHUTDOWN_TIMEOUT_MS = 15_000;

async function main(): Promise<void> {
  const settings = readNodeSettings(
    process.env,
    process.cwd(),
    process.argv.includes(DEV_FLAG) ? "generate" : "require",
  );
  for (const line of describeSettings(settings)) console.log(line);
  const running = await startServer(settings);
  console.log(`GuildBase API listening on http://${settings.host}:${running.port}`);

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal} received, shutting down`);
    const timer = setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    running.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

if (import.meta.main) await main();
