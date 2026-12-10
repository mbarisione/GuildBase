import { TELEGRAM_DRAIN_CRON } from "../../app.ts";
import type { BackgroundTasks } from "../../shared/application/background.ts";

export const CLEANUP_CRON = "31 */3 * * *";

export interface Scheduler {
  stop(): void;
}

export function dueCrons(at: Date): string[] {
  const crons = [TELEGRAM_DRAIN_CRON];
  if (at.getUTCMinutes() === 31 && at.getUTCHours() % 3 === 0) crons.push(CLEANUP_CRON);
  return crons;
}

export function startScheduler(options: {
  readonly run: (cron: string) => Promise<void>;
  readonly background: BackgroundTasks;
  readonly clock?: () => Date;
}): Scheduler {
  const clock = options.clock ?? (() => new Date());
  const running = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  const dispatch = (cron: string) => {
    if (running.has(cron)) return;
    running.add(cron);
    options.background.waitUntil(options.run(cron).finally(() => running.delete(cron)));
  };

  const arm = () => {
    if (stopped) return;
    const now = clock().getTime();
    timer = setTimeout(
      () => {
        for (const cron of dueCrons(clock())) dispatch(cron);
        arm();
      },
      60_000 - (now % 60_000),
    );
    timer.unref();
  };

  dispatch(TELEGRAM_DRAIN_CRON);
  arm();
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
