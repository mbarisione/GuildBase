import type { HttpClient } from "../../../shared/application/http-client.ts";
import type { Config } from "../../../shared/config.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import type { RosterSource } from "../application/ports.ts";
import { DEFAULT_ROSTER_URL } from "../domain/constants.ts";
import { ROSTER_UNAVAILABLE_FOR_LINKING } from "../domain/messages.ts";
import { currentRoster, type CurrentRoster, type RosterPayload } from "../domain/ownership.ts";

export function createRosterSource(http: HttpClient, config: Pick<Config, "TEST_ROSTER" | "ROSTER_URL">): RosterSource {
  return {
    roster: async () => {
      if (config.TEST_ROSTER) return config.TEST_ROSTER as CurrentRoster;
      const response = await http(config.ROSTER_URL || DEFAULT_ROSTER_URL, { cf: { cacheTtl: 60 } });
      if (!response.ok) throw new AppError(503, ROSTER_UNAVAILABLE_FOR_LINKING);
      return currentRoster((await response.json()) as RosterPayload, Date.now());
    },
  };
}
