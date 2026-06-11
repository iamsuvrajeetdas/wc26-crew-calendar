// Daily write budget (Eng E1) — Google's per-account daily anti-abuse cap is
// a 24h lockout, not a backoff-able 429. The budget number is set EMPIRICALLY
// by the spike's multi-hour write soak; this default is a conservative
// placeholder until then (recorded in README after the soak).

export const DEFAULT_DAILY_WRITE_BUDGET = 8_000;

export type Cadence = 2 | 5; // minutes between live title patches

export interface QuotaState {
  dayUtc: string; // "2026-06-13"
  writes: number;
  budget: number;
}

export function dayOf(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Auto-degrade rule (decision #43 made this guard load-bearing): if ≥50% of
 * the daily budget is burned before 12:00 UTC, drop cadence 2 → 5 min for the
 * rest of the day. Live titles stay on; they just breathe slower.
 */
export function effectiveCadence(q: QuotaState, nowMs: number, base: Cadence = 2): Cadence {
  if (q.writes >= q.budget) return 5; // over budget: hard-slow everything still flagged on
  const hourUtc = new Date(nowMs).getUTCHours();
  if (q.writes >= q.budget * 0.5 && hourUtc < 12) return 5;
  return base;
}

/** True when writes must stop entirely (manual runbook: standby account / flags off). */
export function isLockedOut(q: QuotaState): boolean {
  return q.writes >= q.budget * 1.2;
}
