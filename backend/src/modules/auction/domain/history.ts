import { isRecord, stamp, whole } from "./item.ts";
import { MAX_HISTORY_POINTS, MAX_SOURCE_HISTORY_POINTS } from "./market.ts";

export interface HistoryPoint {
  observed_at: string;
  copper: number | null;
  quantity: number | null;
}

export function historyPoints(points: unknown, nowMs: number = Date.now()): HistoryPoint[] {
  const unique = new Map<string, HistoryPoint>();
  for (const p of Array.isArray(points) ? points.slice(0, MAX_SOURCE_HISTORY_POINTS) : []) {
    const point: unknown = p;
    if (!isRecord(point) || !stamp(point.ts, nowMs)) continue;
    const quantity = whole(point.quantity) ? point.quantity : null;
    const copper = quantity === 0 ? null : whole(point.min_unit) && point.min_unit > 0 ? point.min_unit : null;
    const ts = new Date(point.ts).toISOString();
    unique.set(ts, { observed_at: ts, copper, quantity });
  }
  return [...unique.values()].sort((a, b) => a.observed_at.localeCompare(b.observed_at)).slice(-MAX_HISTORY_POINTS);
}
