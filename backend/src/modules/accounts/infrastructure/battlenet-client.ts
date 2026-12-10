import type { HttpClient, HttpRequestInit } from "../../../shared/application/http-client.ts";
import type { Config } from "../../../shared/config.ts";
import type { BattleNetGateway } from "../application/ports.ts";
import { BattleNetError } from "../domain/battlenet-error.ts";
import { ISSUER, PROFILE_ENDPOINT } from "../domain/constants.ts";
import { BATTLENET_UNREACHABLE } from "../domain/messages.ts";

const NETWORK_FAILURES = ["TypeError", "TimeoutError", "AbortError"];
const TIMEOUT_MS = 15_000;

export function createBattleNetClient(
  http: HttpClient,
  config: Pick<Config, "BLIZZARD_CLIENT_ID" | "BLIZZARD_CLIENT_SECRET">,
): BattleNetGateway {
  const safeFetch = async (url: string, options: HttpRequestInit): Promise<Response> => {
    try {
      return await http(url, { ...options, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (cause) {
      const name = (cause as { name?: string } | null | undefined)?.name;
      throw new BattleNetError(503, BATTLENET_UNREACHABLE, {
        reason: "provider_network",
        exceptionType: name && NETWORK_FAILURES.includes(name) ? name : "Error",
      });
    }
  };
  return {
    exchangeToken: (params) =>
      safeFetch(ISSUER + "/token", {
        method: "POST",
        headers: {
          Authorization: "Basic " + btoa(config.BLIZZARD_CLIENT_ID + ":" + config.BLIZZARD_CLIENT_SECRET),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(params).toString(),
      }),
    fetchUserInfo: (accessToken) =>
      safeFetch(ISSUER + "/userinfo", { headers: { Authorization: "Bearer " + accessToken } }),
    fetchProfile: (accessToken) =>
      safeFetch(PROFILE_ENDPOINT, { headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" } }),
  };
}
