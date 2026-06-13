// ESPN MatchSource — the transient layer. One scoreboard call covers all live
// matches (Sync Loop Budget); summaries are fetched per match only when the
// lineup window is open or the match is live and lineups are missing, or at
// full time for scorers. All parses are defensive: zod failure or vocabulary
// surprises degrade to last-known-good, never throw.

import { EspnScoreboardZ, ESPN_SCOREBOARD, ESPN_SUMMARY, assertEventMatches, buildLineup, parseClock } from "../adapters/espn";
import { isInLineupPollWindow } from "../window";
import type { MatchSource } from "../engine";
import type { Lineup, Match, MatchState } from "../types";

function espnStateToMatchState(typeName: string | undefined, stateAttr: string): MatchState | null {
  switch (typeName) {
    case "STATUS_SCHEDULED":
      return "scheduled";
    case "STATUS_FIRST_HALF":
    case "STATUS_HALFTIME":
    case "STATUS_SECOND_HALF":
    case "STATUS_IN_PROGRESS":
      return "live";
    case "STATUS_OVERTIME":
    case "STATUS_FIRST_EXTRA_TIME":
    case "STATUS_SECOND_EXTRA_TIME":
    case "STATUS_HALFTIME_ET":
      return "extra_time";
    case "STATUS_SHOOTOUT":
    case "STATUS_PENALTIES":
      return "penalties";
    case "STATUS_FULL_TIME":
    case "STATUS_FINAL":
    case "STATUS_FINAL_PEN":
      return "final";
    case "STATUS_POSTPONED":
      return "postponed";
    case "STATUS_ABANDONED":
    case "STATUS_SUSPENDED":
    case "STATUS_CANCELED":
      return "abandoned";
    default:
      // Unknown vocab: fall back on the coarse state attribute.
      if (stateAttr === "in") return "live";
      if (stateAttr === "post") return "final";
      if (stateAttr === "pre") return "scheduled";
      return null;
  }
}

export async function fetchSummary(espnEventId: string): Promise<{ lineups: Lineup[] | null; scorers: string[] | null } | null> {
  try {
    const res = await fetch(ESPN_SUMMARY("fifa.world", espnEventId));
    if (!res.ok) return null;
    const json: any = await res.json();
    if (!assertEventMatches(espnEventId, String(json?.header?.id ?? ""))) return null; // id-mismatch guard

    let lineups: Lineup[] | null = null;
    if (Array.isArray(json.rosters)) {
      const built = json.rosters
        .map((team: Parameters<typeof buildLineup>[0]) => buildLineup(team))
        .filter(Boolean) as Lineup[];
      if (built.length > 0) lineups = built;
    }

    let scorers: string[] | null = null;
    if (Array.isArray(json.keyEvents)) {
      const goals = json.keyEvents.filter((e: any) => /goal/i.test(e?.type?.text ?? "") && !/own/i.test(e?.type?.text ?? ""));
      const og = json.keyEvents.filter((e: any) => /own goal/i.test(e?.type?.text ?? ""));
      const fmt = (e: any) => `${(e.participants?.[0]?.athlete?.displayName ?? e.text ?? "?").split(" Goal")[0]} ${e.clock?.displayValue ?? ""}`.trim();
      const all = [...goals.map(fmt), ...og.map((e: any) => `${fmt(e)} (OG)`)];
      if (all.length > 0) scorers = all;
    }
    return { lineups, scorers };
  } catch {
    return null; // degrade, never throw
  }
}


// World Cup news headlines (the day's buzz). We surface the HEADLINE + a link
// to the source article only — never the article body (publisher copyright).
export async function fetchNews(limit = 5): Promise<{ headline: string; url: string }[]> {
  try {
    const res = await fetch("https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.world/news");
    if (!res.ok) return [];
    const json: any = await res.json();
    const out: { headline: string; url: string }[] = [];
    for (const a of json.articles ?? []) {
      const headline = String(a.headline ?? "").trim();
      const url = a?.links?.web?.href ?? "";
      if (headline) out.push({ headline: headline.slice(0, 90), url });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

export class EspnSource implements MatchSource {
  async liveSnapshot(matches: Match[], nowMs: number): Promise<Match[]> {
    const byEspnId = new Map(matches.filter((m) => m.espnEventId).map((m) => [m.espnEventId!, m]));
    if (byEspnId.size === 0) return [];

    let events: any[] = [];
    try {
      const res = await fetch(ESPN_SCOREBOARD());
      if (res.ok) {
        const parsed = EspnScoreboardZ.safeParse(await res.json());
        if (parsed.success) events = parsed.data.events;
        // zod failure: events stays [] -> matches keep last-known-good (flag flip handled by route)
      }
    } catch {
      /* network: degrade */
    }

    const nowIso = new Date(nowMs).toISOString();
    const out: Match[] = [];

    for (const e of events) {
      const current = byEspnId.get(String(e.id));
      if (!current) continue;
      const comp = e.competitions[0];
      const home = comp.competitors.find((c: { homeAway: string }) => c.homeAway === "home");
      const away = comp.competitors.find((c: { homeAway: string }) => c.homeAway === "away");
      const reported = espnStateToMatchState(e.status.type.name, e.status.type.state) ?? current.state;

      const snap: Match = {
        ...current,
        state: reported,
        score:
          home?.score !== undefined && away?.score !== undefined
            ? { home: parseInt(home.score ?? "0", 10) || 0, away: parseInt(away.score ?? "0", 10) || 0, ...(current.score?.pens ? { pens: current.score.pens, aet: true } : {}) }
            : current.score,
        clock: reported === "scheduled" ? null : parseClock(e.status.displayClock, e.status.period, e.status.type.name),
        fetchedAtUtc: nowIso,
      };

      // Summary fetch: lineup window, or live without lineups, or just-finished without scorers.
      const wantLineups = (isInLineupPollWindow(nowMs, snap.kickoffUtc) || reported === "live") && !snap.lineups;
      const wantScorers = reported === "final" && !snap.scorers;
      if ((wantLineups || wantScorers) && snap.espnEventId) {
        const extra = await fetchSummary(snap.espnEventId);
        if (extra?.lineups && wantLineups) {
          snap.lineups = extra.lineups;
          if (snap.state === "scheduled") snap.state = "lineups";
        }
        if (extra?.scorers && wantScorers) snap.scorers = extra.scorers;
      }
      out.push(snap);
    }
    return out;
  }
}
