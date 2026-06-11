// Match windows are kickoff-relative UTC intervals — NEVER calendar-date
// equality (Eng E3: a 02:00 UTC kickoff straddles days and would silently
// get no lineup polling under date-equality logic).

export const WINDOW_BEFORE_MS = 90 * 60_000; // T-90: lineup polling starts
export const WINDOW_AFTER_MS = 180 * 60_000; // T+180: covers ET + pens + FT confirm
export const LINEUP_POLL_START_MS = 75 * 60_000; // T-75 per Sync Loop Budget

export function isInWindow(nowMs: number, kickoffUtc: string): boolean {
  const k = Date.parse(kickoffUtc);
  return nowMs >= k - WINDOW_BEFORE_MS && nowMs <= k + WINDOW_AFTER_MS;
}

export function isInLineupPollWindow(nowMs: number, kickoffUtc: string): boolean {
  const k = Date.parse(kickoffUtc);
  return nowMs >= k - LINEUP_POLL_START_MS && nowMs < k;
}

/** Idle guard (Eng E2): true when NO match is in window — the tick must exit <100ms. */
export function isIdle(nowMs: number, kickoffs: string[]): boolean {
  return !kickoffs.some((k) => isInWindow(nowMs, k));
}
