// football-data.org adapter — authoritative for fixtures, bracket, terminal
// state + final score (source precedence, Eng A3). Free tier: ~10 req/min,
// World Cup 2026 included, NO lineups/scorers (those come from ESPN).
// zod failure must FLIP the adapter health flag, never throw (Eng 2am-a).

import { z } from "zod";

export const FD_BASE = "https://api.football-data.org/v4";
export const FD_WC_COMPETITION = "WC"; // verified at Hour-1.5 spike

const TeamZ = z.object({
  name: z.string().nullable(),
  tla: z.string().nullable().optional(),
});

const ScoreZ = z.object({
  winner: z.string().nullable(),
  duration: z.string(), // REGULAR | EXTRA_TIME | PENALTY_SHOOTOUT
  fullTime: z.object({ home: z.number().nullable(), away: z.number().nullable() }),
  penalties: z
    .object({ home: z.number().nullable(), away: z.number().nullable() })
    .optional(),
});

export const FdMatchZ = z.object({
  id: z.number(),
  utcDate: z.string(),
  status: z.string(), // SCHEDULED|TIMED|IN_PLAY|PAUSED|FINISHED|POSTPONED|SUSPENDED|CANCELLED
  stage: z.string(),
  group: z.string().nullable(),
  homeTeam: TeamZ,
  awayTeam: TeamZ,
  score: ScoreZ,
  venue: z.string().nullable().optional(),
});

export const FdMatchesResponseZ = z.object({ matches: z.array(FdMatchZ) });
export type FdMatch = z.infer<typeof FdMatchZ>;

export interface AdapterResult<T> {
  ok: boolean;
  data?: T;
  /** Set on schema drift — caller flips the health flag and alerts. */
  schemaError?: string;
  httpStatus?: number;
}

export async function fetchFixtures(apiKey: string): Promise<AdapterResult<FdMatch[]>> {
  const res = await fetch(`${FD_BASE}/competitions/${FD_WC_COMPETITION}/matches`, {
    headers: { "X-Auth-Token": apiKey },
  });
  if (!res.ok) return { ok: false, httpStatus: res.status };
  const json = await res.json();
  const parsed = FdMatchesResponseZ.safeParse(json);
  if (!parsed.success) return { ok: false, schemaError: parsed.error.message.slice(0, 500) };
  return { ok: true, data: parsed.data.matches };
}

/** fd.org status -> our MatchState (terminal states only are authoritative here). */
export function fdStatusToState(status: string): "scheduled" | "live" | "final" | "postponed" | "abandoned" | null {
  switch (status) {
    case "SCHEDULED":
    case "TIMED":
      return "scheduled";
    case "IN_PLAY":
    case "PAUSED":
      return "live";
    case "FINISHED":
      return "final";
    case "POSTPONED":
      return "postponed";
    case "SUSPENDED":
    case "CANCELLED":
      return "abandoned";
    default:
      return null; // unknown vocab — treated as schema drift signal, not a throw
  }
}
