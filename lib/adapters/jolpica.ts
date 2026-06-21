// Jolpica (Ergast-compatible) F1 adapter — free, no key, per-session UTC times.
// Source verified GREEN at spike (2026-06-21). One race weekend expands into up
// to 7 `matches` rows (one per session). Synthetic ids are STABLE across
// reschedules (id keys on round+session, not on the time) so a time change
// moves the event in place instead of orphaning it.
// zod failure returns schemaError (caller flips the F1 health flag), never throws.

import { z } from "zod";
import type { F1SessionCode } from "../render-f1";

export const JOLPICA_BASE = "https://api.jolpi.ca/ergast/f1";

const SessionZ = z.object({ date: z.string(), time: z.string().optional() });

const RaceZ = z.object({
  season: z.string(),
  round: z.string(),
  raceName: z.string(),
  Circuit: z.object({
    circuitName: z.string(),
    Location: z.object({ country: z.string(), locality: z.string().optional() }),
  }),
  date: z.string(),
  time: z.string().optional(),
  FirstPractice: SessionZ.optional(),
  SecondPractice: SessionZ.optional(),
  ThirdPractice: SessionZ.optional(),
  SprintQualifying: SessionZ.optional(),
  Sprint: SessionZ.optional(),
  Qualifying: SessionZ.optional(),
});

export const JolpicaResponseZ = z.object({
  MRData: z.object({ RaceTable: z.object({ Races: z.array(RaceZ) }) }),
});
type Race = z.infer<typeof RaceZ>;

export interface F1Session {
  id: string; // f1-2026-r8-race
  season: string;
  round: number;
  roundLabel: string; // "Round 8"
  gp: string; // "Austrian GP" (shortened)
  sessionCode: F1SessionCode;
  kickoffUtc: string; // ISO 8601
  circuit: string; // "Red Bull Ring"
  country: string; // "Austria"
}

export interface AdapterResult<T> {
  ok: boolean;
  data?: T;
  schemaError?: string;
  httpStatus?: number;
}

/** "Austrian Grand Prix" -> "Austrian GP". */
export function shortGp(raceName: string): string {
  return raceName.replace(/grand prix/i, "GP").replace(/\s+/g, " ").trim();
}

// Ergast session field -> our session code. Order = chronological within a weekend.
const SESSION_FIELDS: [keyof Race, F1SessionCode][] = [
  ["FirstPractice", "FP1"],
  ["SecondPractice", "FP2"],
  ["ThirdPractice", "FP3"],
  ["SprintQualifying", "SPRINT_QUALIFYING"],
  ["Sprint", "SPRINT"],
  ["Qualifying", "QUALIFYING"],
];

function toIso(date: string, time?: string): string | null {
  if (!time) return null; // session time TBA — can't schedule, skip
  const d = new Date(`${date}T${time.endsWith("Z") || time.includes("+") ? time : time + "Z"}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function expandRace(r: Race): F1Session[] {
  const round = Number(r.round);
  const base = {
    season: r.season,
    round,
    roundLabel: `Round ${r.round}`,
    gp: shortGp(r.raceName),
    circuit: r.Circuit.circuitName,
    country: r.Circuit.Location.country,
  };
  const out: F1Session[] = [];
  const push = (code: F1SessionCode, date: string, time?: string) => {
    const kickoffUtc = toIso(date, time);
    if (!kickoffUtc) return;
    out.push({ ...base, id: `f1-${r.season}-r${r.round}-${code.toLowerCase()}`, sessionCode: code, kickoffUtc });
  };
  for (const [field, code] of SESSION_FIELDS) {
    const s = r[field] as { date: string; time?: string } | undefined;
    if (s) push(code, s.date, s.time);
  }
  push("RACE", r.date, r.time); // the race itself lives at the top level
  return out.sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc));
}

/** Parse a Jolpica season payload into per-session rows (pure — used by tests + fetch). */
export function parseF1Season(json: unknown): AdapterResult<F1Session[]> {
  const parsed = JolpicaResponseZ.safeParse(json);
  if (!parsed.success) return { ok: false, schemaError: parsed.error.message.slice(0, 300) };
  const sessions = parsed.data.MRData.RaceTable.Races.flatMap(expandRace);
  return { ok: true, data: sessions };
}

export async function fetchF1Season(year: number): Promise<AdapterResult<F1Session[]>> {
  let res: Response;
  try {
    res = await fetch(`${JOLPICA_BASE}/${year}.json`, { headers: { "User-Agent": "wc26crew/1.0" } });
  } catch (e) {
    return { ok: false, schemaError: `fetch failed: ${String(e).slice(0, 120)}` };
  }
  if (!res.ok) return { ok: false, httpStatus: res.status, schemaError: `HTTP ${res.status}` };
  return parseF1Season(await res.json());
}
