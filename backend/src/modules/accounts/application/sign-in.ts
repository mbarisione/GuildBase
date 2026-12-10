import { AppError } from "../../../shared/domain/app-error.ts";
import {
  LOGIN_ATTEMPT_LIMIT,
  LOGIN_WINDOW_MS,
  MAX_AUTH_CODE_CHARS,
  OAUTH_TRANSACTION_MS,
  SESSION_LIFETIME_MS,
  ISSUER,
} from "../domain/constants.ts";
import { isHexToken } from "../domain/cookies.ts";
import { IDENTITY_NOT_VERIFIED, STABLE_IDENTIFIER_MISSING } from "../domain/messages.ts";
import { BattleNetError } from "../domain/battlenet-error.ts";
import {
  describeFailure,
  displayName,
  failureOutcome,
  isBattleNetConfigured,
  type IdentityShape,
} from "../domain/oauth.ts";
import { discover, rememberTokens } from "./ownership.ts";
import type { AccountsDeps, KnownAccount } from "./ports.ts";
import { exchangeToken } from "./token-exchange.ts";

export interface LoginInput {
  readonly clientAddress: string | null;
  readonly destination: string | null;
}

export type LoginResult =
  | { readonly kind: "unconfigured" }
  | { readonly kind: "rate_limited" }
  | { readonly kind: "started"; readonly state: string; readonly browser: string };

export async function startLogin(deps: AccountsDeps, input: LoginInput, now: Date): Promise<LoginResult> {
  if (!isBattleNetConfigured(deps.config)) return { kind: "unconfigured" };
  const rateKey = await deps.crypto.sha256(
    (input.clientAddress || "local") + "|" + Math.floor(now.getTime() / LOGIN_WINDOW_MS),
  );
  const attempts = await deps.repository.countLoginAttempt(
    rateKey,
    new Date(now.getTime() + LOGIN_WINDOW_MS).toISOString(),
  );
  if (attempts > LOGIN_ATTEMPT_LIMIT) return { kind: "rate_limited" };
  const state = deps.crypto.token();
  const browser = deps.crypto.token();
  await deps.repository.startOAuthTransaction(
    await deps.crypto.sha256(state),
    await deps.crypto.sha256(browser),
    now.toISOString(),
    new Date(now.getTime() + OAUTH_TRANSACTION_MS).toISOString(),
  );
  if (input.destination) await deps.repository.saveOAuthDestination(await deps.crypto.sha256(state), input.destination);
  return { kind: "started", state, browser };
}

export interface CallbackInput {
  readonly state: string | null;
  readonly browser: string | undefined;
  readonly denied: boolean;
  readonly code: string | null;
  readonly redirectUri: string;
  readonly previousSession: string | undefined;
}

export interface CallbackResult {
  readonly outcome: string;
  readonly session: string | null;
  readonly destination: string | null;
}

const refused = (outcome: string, destination: string | null = null): CallbackResult => ({
  outcome,
  session: null,
  destination,
});

interface Identity {
  sub?: unknown;
  id?: unknown;
  battletag?: unknown;
}

export async function completeLogin(deps: AccountsDeps, input: CallbackInput, now: Date): Promise<CallbackResult> {
  const { state, browser } = input;
  if (!isBattleNetConfigured(deps.config) || !isHexToken(state) || !isHexToken(browser))
    return refused("invalid_state");
  const consumed = await deps.repository.consumeOAuthTransaction(
    await deps.crypto.sha256(state),
    await deps.crypto.sha256(browser),
    now.toISOString(),
  );
  if (!consumed) return refused("invalid_state");
  const destination = await deps.repository.findOAuthDestination(consumed.state_hash);
  if (input.denied) return refused("denied", destination);
  const code = input.code;
  if (!code || code.length > MAX_AUTH_CODE_CHARS) return refused("invalid_code", destination);
  let phase = "token_exchange";
  let identityShape: IdentityShape | null = null;
  try {
    const tokens = await exchangeToken(deps, {
      grant_type: "authorization_code",
      code,
      redirect_uri: input.redirectUri,
    });
    phase = "userinfo";
    const response = await deps.battlenet.fetchUserInfo(tokens.access_token);
    if (!response.ok) throw new BattleNetError(502, IDENTITY_NOT_VERIFIED, { upstreamStatus: response.status });
    const identity = (await response.json()) as Identity;
    phase = "identity_shape";
    identityShape = { sub_type: typeof identity.sub, id_type: typeof identity.id };
    if (typeof identity.sub !== "string" || !identity.sub || identity.sub.length > 255)
      throw new AppError(502, STABLE_IDENTIFIER_MISSING);
    phase = "account_store";
    let account: KnownAccount | null = await deps.repository.findAccount(ISSUER, identity.sub);
    const display = displayName(identity.battletag);
    if (!account) {
      const id = deps.crypto.uuid();
      const participantId = deps.crypto.uuid();
      try {
        await deps.repository.createAccount({
          participantId,
          nickname: display + " · " + participantId.slice(0, 6),
          participantTokenHash: await deps.crypto.sha256(deps.crypto.token()),
          accountId: id,
          subject: identity.sub,
          displayName: display,
          createdAt: now.toISOString(),
        });
      } catch {
        account = await deps.repository.findAccount(ISSUER, identity.sub);
        if (!account) throw new Error("Account creation failed");
      }
      if (!account) account = { id, participant_id: participantId };
    }
    if (account.disabled_at) return refused("disabled");
    await deps.repository.recordLogin(account.id, now.toISOString(), display);
    phase = "token_store";
    await rememberTokens(deps, account, tokens, now);
    phase = "ownership";
    await discover(deps, account, tokens.access_token, now, tokens.ownership_scope_missing);
    const value = deps.crypto.token();
    phase = "session_store";
    await deps.repository.replaceSession({
      previousTokenHash: input.previousSession ? await deps.crypto.sha256(input.previousSession) : null,
      tokenHash: await deps.crypto.sha256(value),
      sessionId: deps.crypto.uuid(),
      accountId: account.id,
      csrfToken: deps.crypto.token(),
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS).toISOString(),
    });
    return { outcome: "ok", session: value, destination };
  } catch (cause) {
    const diagnostic = describeFailure(cause, phase, identityShape, now.toISOString());
    await deps.repository.recordOAuthFailure(JSON.stringify(diagnostic)).catch(() => undefined);
    return refused(failureOutcome(diagnostic), destination);
  }
}
