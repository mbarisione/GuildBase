import { BattleNetError } from "../domain/battlenet-error.ts";
import { TOKEN_EXCHANGE_REJECTED, TOKEN_RESPONSE_NOT_JSON } from "../domain/messages.ts";
import { normalizeTokenResponse, type TokenGrant, type TokenPayload } from "../domain/oauth.ts";
import type { AccountsDeps } from "./ports.ts";

export async function exchangeToken(deps: AccountsDeps, params: Record<string, string>): Promise<TokenGrant> {
  const response = await deps.battlenet.exchangeToken(params);
  if (!response.ok) throw new BattleNetError(502, TOKEN_EXCHANGE_REJECTED, { upstreamStatus: response.status });
  let data: TokenPayload;
  try {
    data = (await response.json()) as TokenPayload;
  } catch {
    throw new BattleNetError(502, TOKEN_RESPONSE_NOT_JSON, {
      upstreamStatus: response.status,
      reason: "token_not_json",
    });
  }
  return normalizeTokenResponse(data, response.status);
}
