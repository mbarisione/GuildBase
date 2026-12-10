import type { HttpClient } from "../../../shared/application/http-client.ts";
import type { BotApi } from "../application/ports.ts";
import { DeliveryProblem } from "../domain/delivery-problem.ts";

interface BotEnvelope {
  ok?: unknown;
  result?: unknown;
  error_code?: unknown;
  description?: unknown;
  parameters?: { retry_after?: unknown };
}

const TIMEOUT_MS = 5000;
const DEFAULT_RETRY_SECONDS = 60;

export function createBotApi(http: HttpClient, botToken: string | undefined): BotApi {
  return {
    async call(method, body) {
      let response: Response;
      try {
        response = await http(`https://api.telegram.org/bot${botToken}/${method}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new DeliveryProblem("transport_ambiguous");
      }
      let data: BotEnvelope;
      try {
        data = (await response.json()) as BotEnvelope;
      } catch {
        throw new DeliveryProblem("response_ambiguous", response.status);
      }
      if (response.ok && data.ok === true) return data.result;
      const code = Number(data.error_code) || response.status;
      const description = String(data.description || "").toLowerCase();
      if (code === 429) {
        const retry = Number(data.parameters?.retry_after);
        throw new DeliveryProblem(
          "rate_limited",
          429,
          Number.isSafeInteger(retry) && retry > 0 ? retry : DEFAULT_RETRY_SECONDS,
        );
      }
      if (code === 401 || code === 403) throw new DeliveryProblem("permission_denied", code);
      if (code === 400 && description.includes("message is not modified"))
        throw new DeliveryProblem("not_modified", 400);
      if (
        code === 400 &&
        (description.includes("message to edit not found") || description.includes("message can't be edited"))
      )
        throw new DeliveryProblem("message_missing", 400);
      throw new DeliveryProblem(code >= 500 ? "response_ambiguous" : "request_rejected", code);
    },
  };
}
