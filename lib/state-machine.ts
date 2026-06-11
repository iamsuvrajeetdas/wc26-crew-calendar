// Transition WHITELIST (Eng A2) — replaces the monotonic rank guard, because
// backward/lateral moves are required: live→abandoned, postponed→scheduled
// (rescheduled), lineups→postponed. Scores are DATA, never state-ordered —
// a VAR correction re-renders without a transition.
//
// Source precedence (Eng A3): ESPN is authoritative for transient states
// (lineups/live/clock); football-data.org is authoritative for terminal state
// + final score. A fd.org-confirmed `final` is sticky: no transition leaves it.

import type { MatchState } from "./types";

const WHITELIST: Record<MatchState, readonly MatchState[]> = {
  scheduled: ["lineups", "live", "postponed"],
  lineups: ["live", "postponed"],
  live: ["extra_time", "final", "abandoned"], // halftime is a clock state, not a match state
  extra_time: ["penalties", "final", "abandoned"],
  penalties: ["final", "abandoned"],
  final: [], // terminal + sticky
  postponed: ["scheduled"], // rescheduled
  abandoned: ["scheduled"], // replay scheduled (rare, allowed)
};

export function canTransition(from: MatchState, to: MatchState): boolean {
  if (from === to) return true; // same-state data refresh is always allowed
  return WHITELIST[from].includes(to);
}

/**
 * Apply an upstream-reported state. Returns the state to persist.
 * Off-whitelist reports are rejected (keep current) — they're either upstream
 * glitches or out-of-order ticks; the stale-write guard handles the latter.
 */
export function applyTransition(current: MatchState, reported: MatchState): {
  next: MatchState;
  changed: boolean;
  rejected: boolean;
} {
  if (current === reported) return { next: current, changed: false, rejected: false };
  if (canTransition(current, reported)) return { next: reported, changed: true, rejected: false };
  return { next: current, changed: false, rejected: true };
}
