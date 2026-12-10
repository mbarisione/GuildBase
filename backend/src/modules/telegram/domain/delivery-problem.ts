export class DeliveryProblem extends Error {
  readonly reason: string;
  readonly status: number | null;
  readonly retry: number;
  dataset?: string;

  constructor(reason: string, status: number | null = null, retry = 0) {
    super(reason);
    this.reason = reason;
    this.status = status;
    this.retry = retry;
  }
}

export function sourceUnavailable(dataset: string, status?: number): DeliveryProblem {
  const problem = new DeliveryProblem("source_unavailable", status);
  problem.dataset = dataset;
  return problem;
}

export function bindingConflict(error: unknown): boolean {
  const failure = error as { message?: unknown; cause?: { message?: unknown } } | null | undefined;
  const text = String(failure?.message || "") + " " + String(failure?.cause?.message || "");
  return (
    /UNIQUE constraint failed/i.test(text) &&
    (text.includes("telegram message binding") ||
      ["telegram_outbox", "telegram_vacancies"].some((table) =>
        ["bot_id", "chat_id", "message_id"].every((column) => text.includes(table + "." + column)),
      ))
  );
}
