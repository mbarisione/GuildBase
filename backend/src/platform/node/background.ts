import type { BackgroundTasks } from "../../shared/application/background.ts";

export interface DrainableBackground extends BackgroundTasks {
  readonly pending: number;
  drain(): Promise<void>;
}

export function createBackgroundRunner(): DrainableBackground {
  const tasks = new Set<Promise<void>>();
  return {
    get pending() {
      return tasks.size;
    },
    waitUntil(task) {
      const tracked: Promise<void> = Promise.resolve(task)
        .then(
          () => undefined,
          () => undefined,
        )
        .finally(() => tasks.delete(tracked));
      tasks.add(tracked);
    },
    async drain() {
      while (tasks.size) await Promise.all([...tasks]);
    },
  };
}
