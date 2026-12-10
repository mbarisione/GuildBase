export interface BackgroundTasks {
  waitUntil(task: Promise<unknown>): void;
}
