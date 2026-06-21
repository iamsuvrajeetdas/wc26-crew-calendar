// Domain types — mirrors supabase/migrations/001_schema.sql.
// Frozen-template contract: anything rendered from these types is a reconciler
// hash input (see lib/render.ts). Extend carefully.

export type MatchState =
  | "scheduled"
  | "lineups" // lineups posted, pre-kickoff
  | "live"
  | "extra_time"
  | "penalties"
  | "final"
  | "postponed"
  | "abandoned";

export interface TeamRef {
  /** FIFA-style 3-letter code, e.g. "ARG". Placeholders use bracket slots, e.g. "1A", "W49". */
  code: string;
  name: string;
  /** True while this side is an unresolved bracket slot. */
  placeholder: boolean;
}

export interface Score {
  home: number;
  away: number;
  /** Penalty shootout score, present only when state went through penalties. */
  pens?: { home: number; away: number };
  aet?: boolean;
}

export interface LineupRow {
  /** e.g. "GK" | "DF" | "MF" | "FW" */
  pos: string;
  players: string[];
}

export interface Lineup {
  teamCode: string;
  formation: string; // "4-3-3"
  rows: LineupRow[];
}

export type ClockState =
  | { kind: "minute"; minute: number; stoppage?: number } // 78 | 45+3
  | { kind: "ht" }
  | { kind: "et_minute"; minute: number; stoppage?: number }
  | { kind: "pens" }
  | { kind: "unparseable" }; // defensive fallback -> render "LIVE"

export interface Match {
  id: string; // football-data.org match id (authoritative)
  espnEventId: string | null; // crosswalk, filled at spike time
  state: MatchState;
  kickoffUtc: string; // ISO 8601
  stage: string; // "GROUP" | "R32" | "R16" | "QF" | "SF" | "3RD" | "FINAL"
  group: string | null; // "Group C" during group stage
  home: TeamRef;
  away: TeamRef;
  score: Score | null;
  clock: ClockState | null;
  lineups: Lineup[] | null;
  scorers: string[] | null; // post-match, ESPN-sourced, e.g. "Álvarez 23'"
  venue: string | null;
  city: string | null;
  venueTzLabel: string | null; // e.g. "ET" — used by the staleness footer
  /** Wall-clock at the data fetch that produced this snapshot (stale-write guard). */
  fetchedAtUtc: string;
  /** Series discriminator: absent/"wc26" = World Cup soccer, "f1" = Formula 1 session. */
  series?: string;
  /** Pre-rendered event label for non-soccer series (F1 session title); null for soccer. */
  label?: string | null;
}

export type EventKind = "match" | "alert" | "scenario";

export interface AlertMoment {
  kind: "goal" | "own_goal" | "red_card" | "lineups" | "pens_start";
  teamCode: string;
  player?: string;
  minute?: number;
  scoreAfter?: Score; // for goal alerts
  homeCode: string;
  awayCode: string;
}
