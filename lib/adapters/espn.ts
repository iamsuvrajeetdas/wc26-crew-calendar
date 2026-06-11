// ESPN unofficial public JSON adapter — the fragile-by-design layer (premise 4).
// Authoritative for TRANSIENT data only: lineups, live score, clock, scorers.
// One scoreboard call covers ALL live matches. League slug + exact response
// shapes are VERIFIED at the Hour-1.5 spike (sportsdataverse-js is the map);
// the schemas below are deliberately permissive skeletons until then.
// zod failure flips ESPN_ADAPTER_ENABLED off (alert email) — never throws.

import { z } from "zod";
import type { ClockState } from "../types";

// Spike task: confirm slug for WC2026 — sportsdataverse uses "fifa.world".
export const ESPN_SCOREBOARD = (slug = "fifa.world") =>
  `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard`;
export const ESPN_SUMMARY = (slug: string, eventId: string) =>
  `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/summary?event=${eventId}`;

export const EspnCompetitorZ = z.object({
  id: z.string(),
  homeAway: z.string(),
  score: z.string().optional(),
  team: z.object({ displayName: z.string(), abbreviation: z.string().optional() }),
});

export const EspnEventZ = z.object({
  id: z.string(),
  date: z.string(),
  status: z.object({
    displayClock: z.string().optional(),
    period: z.number().optional(),
    type: z.object({ state: z.string(), name: z.string().optional() }),
  }),
  competitions: z
    .array(z.object({ competitors: z.array(EspnCompetitorZ) }))
    .min(1),
});

export const EspnScoreboardZ = z.object({ events: z.array(EspnEventZ) });
export type EspnEvent = z.infer<typeof EspnEventZ>;

/**
 * Parse ESPN's displayClock + period into our ClockState.
 * Full vocabulary (HT, stoppage, suspended…) is enumerated at the spike;
 * ANYTHING unparseable falls back to {kind:"unparseable"} -> renders "LIVE"
 * (Eng H1 defensive fallback) rather than guessing.
 */
export function parseClock(displayClock: string | undefined, period: number | undefined, statusName?: string): ClockState {
  if (statusName === "STATUS_HALFTIME") return { kind: "ht" };
  if (statusName === "STATUS_SHOOTOUT" || statusName === "STATUS_PENALTIES") return { kind: "pens" };
  if (!displayClock) return { kind: "unparseable" };
  const m = displayClock.match(/^(\d{1,3})'(?:\s*\+\s*(\d{1,2})'?)?$/);
  if (!m) return { kind: "unparseable" };
  const minute = parseInt(m[1], 10);
  const stoppage = m[2] ? parseInt(m[2], 10) : undefined;
  const et = (period ?? 0) > 2 || minute > 90;
  return et
    ? { kind: "et_minute", minute, ...(stoppage ? { stoppage } : {}) }
    : { kind: "minute", minute, ...(stoppage ? { stoppage } : {}) };
}

/** Id-mismatch guard (hostile-QA test): the summary response must echo the queried event. */
export function assertEventMatches(queriedEventId: string, responseEventId: string): boolean {
  return queriedEventId === responseEventId;
}
