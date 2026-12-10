import { isTimeoutError } from "../domain/errors.ts";
import { isMarketHouse } from "../domain/item.ts";
import { isFresh } from "../domain/freshness.ts";
import { BUDGET_MS, diagnosticKey, GATE_INTERVAL_MS, houseKey, MARKET, REQUEST_TIMEOUT_MS } from "../domain/market.ts";
import type { AuctionDeps, Budget } from "./ports.ts";

async function recordDiagnostic(deps: AuctionDeps, path: string, reason: string, status: number | null = null) {
  await deps.repository.putCache(
    diagnosticKey(),
    { path: path.split("?")[0], reason, http_status: status, observed_at: new Date(deps.clock()).toISOString() },
    new Date(deps.clock()),
    true,
  );
}

async function request(deps: AuctionDeps, path: string, budget: Budget, binary: boolean): Promise<Response> {
  const now = deps.clock();
  const next = await deps.repository.reserveGate(now, binary);
  if (next === null) throw new Error("provider_backoff");
  const delay = next - GATE_INTERVAL_MS - now;
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  const remaining = (budget.deadline ?? deps.clock() + BUDGET_MS) - deps.clock();
  if (remaining <= 0) {
    await recordDiagnostic(deps, path, "budget_exhausted");
    throw new Error("provider_unavailable");
  }
  let response: Response;
  try {
    response = await deps.http(MARKET.origin + path, {
      headers: { Accept: binary ? "image/jpeg,image/png,image/webp" : "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, remaining)),
    });
  } catch (error) {
    await recordDiagnostic(deps, path, isTimeoutError(error) ? "timeout" : "network");
    throw new Error("provider_unavailable");
  }
  if (!response.ok) {
    if (response.status === 429 || (response.status === 503 && (!binary || response.headers.has("Retry-After")))) {
      const value = response.headers.get("Retry-After");
      const seconds = Number(value);
      const retry = value
        ? Number.isFinite(seconds)
          ? deps.clock() + Math.max(1, seconds) * 1000
          : Date.parse(value)
        : deps.clock() + 60000;
      await deps.repository.delayGate(Number.isFinite(retry) ? retry : deps.clock() + 60000);
    }
    await recordDiagnostic(deps, path, "http", response.status);
    throw new Error("provider_http_" + response.status);
  }
  return response;
}

export async function fetchJson(deps: AuctionDeps, path: string, budget: Budget): Promise<unknown> {
  const response = await request(deps, path, budget, false);
  try {
    return await response.json();
  } catch (error) {
    await recordDiagnostic(deps, path, isTimeoutError(error) ? "timeout" : "invalid_json", response.status);
    throw new Error("provider_unavailable");
  }
}

export const fetchBinary = (deps: AuctionDeps, path: string, budget: Budget): Promise<Response> =>
  request(deps, path, budget, true);

export async function verifyMarket(deps: AuctionDeps, now: Date, budget: Budget): Promise<void> {
  const old = await deps.repository.cached<unknown>(houseKey());
  if (old && isFresh(old, now)) {
    if (old.failed) throw new Error("market_not_verified");
    return;
  }
  try {
    const rows = await fetchJson(deps, "/v1/houses", budget);
    if (!Array.isArray(rows) || !rows.some((row) => isMarketHouse(row))) throw new Error("market_mismatch");
    await deps.repository.putCache(houseKey(), { verified: true }, now);
  } catch (error) {
    await deps.repository.putCache(houseKey(), {}, now, true);
    throw error;
  }
}
