// Qualification scenarios (accepted scope, WITHIN-GROUP ONLY — the cross-group
// best-third-place table is explicitly out of scope; a wrong "you advance if…"
// is worse than none. Disclaimer is part of the frozen text.)
//
// When a followed team has played exactly 2 of 3 group games, an event lands
// on the final-matchday morning: "🔮 BRA: route to the knockouts" with the
// win/draw/lose breakdown including the parallel match's required results.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Match } from "./types";
import { rowToMatch, supabase } from "./db";
import { GcalWriter, hasGoogleCreds } from "./gcal";
import { kickoffLocal } from "./crewtz";

interface Row {
  code: string;
  pts: number;
  gd: number;
  gf: number;
}

/** Standings from FINISHED group matches (+ optional hypothetical results). */
export function computeStandings(
  codes: string[],
  results: { home: string; away: string; hg: number; ag: number }[],
): Row[] {
  const t = new Map<string, Row>(codes.map((c) => [c, { code: c, pts: 0, gd: 0, gf: 0 }]));
  for (const r of results) {
    const h = t.get(r.home);
    const a = t.get(r.away);
    if (!h || !a) continue;
    h.gf += r.hg;
    a.gf += r.ag;
    h.gd += r.hg - r.ag;
    a.gd += r.ag - r.hg;
    if (r.hg > r.ag) h.pts += 3;
    else if (r.hg < r.ag) a.pts += 3;
    else {
      h.pts += 1;
      a.pts += 1;
    }
  }
  return [...t.values()].sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf || x.code.localeCompare(y.code));
}

type Outcome = "W" | "D" | "L";

function hypothetical(m: Match, perspective: string, o: Outcome): { home: string; away: string; hg: number; ag: number } {
  const isHome = m.home.code === perspective;
  // 1-0 margins; exact margins (and GD ties they create) are explicitly not modeled.
  const win = o === "W";
  const draw = o === "D";
  return {
    home: m.home.code,
    away: m.away.code,
    hg: draw ? 0 : (win === isHome ? 1 : 0),
    ag: draw ? 0 : (win === isHome ? 0 : 1),
  };
}

export interface Scenario {
  team: string;
  group: string;
  finalKickoffUtc: string;
  title: string;
  body: string;
}

export function scenarioForTeam(team: string, groupMatches: Match[]): Scenario | null {
  const group = groupMatches[0]?.group ?? "";
  const finished = groupMatches.filter((m) => m.state === "final" && m.score);
  const upcoming = groupMatches.filter((m) => m.state === "scheduled" || m.state === "lineups");
  const involves = (m: Match, c: string) => m.home.code === c || m.away.code === c;

  const teamFinal = upcoming.find((m) => involves(m, team));
  if (!teamFinal) return null;
  if (finished.filter((m) => involves(m, team)).length !== 2) return null;

  const codes = [...new Set(groupMatches.flatMap((m) => [m.home.code, m.away.code]))];
  const baseResults = finished.map((m) => ({
    home: m.home.code,
    away: m.away.code,
    hg: m.score!.home,
    ag: m.score!.away,
  }));
  const parallel = upcoming.find((m) => m !== teamFinal && !involves(m, team)) ?? null;

  const parallelLabel = (po: Outcome): string => {
    if (!parallel) return "";
    if (po === "D") return `${parallel.home.code}–${parallel.away.code} draw`;
    return po === "W" ? `${parallel.home.code} beat ${parallel.away.code}` : `${parallel.away.code} beat ${parallel.home.code}`;
  };

  const advances = (to: Outcome, po: Outcome | null): boolean => {
    const hyp = [hypothetical(teamFinal, team, to)];
    if (parallel && po) hyp.push(hypothetical(parallel, parallel.home.code, po === "L" ? "L" : po === "W" ? "W" : "D"));
    const table = computeStandings(codes, [...baseResults, ...hyp]);
    return table.findIndex((r) => r.code === team) < 2;
  };

  const lines: string[] = [];
  const EMO: Record<Outcome, string> = { W: "✅ Win", D: "🤝 Draw", L: "❌ Lose" };
  for (const to of ["W", "D", "L"] as Outcome[]) {
    const pos = parallel ? (["W", "D", "L"] as Outcome[]) : [null];
    const good = pos.filter((po) => advances(to, po as Outcome | null));
    if (good.length === pos.length) lines.push(`${EMO[to]} → top-2 spot secured`);
    else if (good.length === 0) lines.push(`${EMO[to]} → out of the top 2`);
    else lines.push(`${EMO[to]} → through if ${good.map((po) => parallelLabel(po as Outcome)).join(" or ")}`);
  }

  return {
    team,
    group,
    finalKickoffUtc: teamFinal.kickoffUtc,
    title: `🔮 ${team}: route to the knockouts`,
    body:
      `${group} — final matchday\n\n` +
      lines.join("\n") +
      `\n\n⚠️ Margins and best-third-place paths aren't modeled — finishing 3rd can still be enough.` +
      `\n\n🕗 ${team} play: ${kickoffLocal(teamFinal.kickoffUtc)}`,
  };
}

/** Mint/refresh/remove scenario events for every friend's followed teams. */
export async function syncScenarios(sb: SupabaseClient = supabase()): Promise<{ upserted: number; removed: number } | { skipped: string }> {
  if (!hasGoogleCreds()) return { skipped: "no google creds" };
  const [{ data: friends }, { data: follows }, { data: groupRows }] = await Promise.all([
    sb.from("friends").select("id, calendar_id").not("calendar_id", "is", null),
    sb.from("follows").select("friend_id, team_code"),
    sb.from("matches").select("*").eq("stage", "GROUP"),
  ]);
  const matchesByGroup = new Map<string, Match[]>();
  for (const r of groupRows ?? []) {
    const m = rowToMatch(r);
    if (!m.group) continue;
    if (!matchesByGroup.has(m.group)) matchesByGroup.set(m.group, []);
    matchesByGroup.get(m.group)!.push(m);
  }
  const groupOfTeam = new Map<string, string>();
  for (const [g, ms] of matchesByGroup) for (const m of ms) {
    if (!m.home.placeholder) groupOfTeam.set(m.home.code, g);
    if (!m.away.placeholder) groupOfTeam.set(m.away.code, g);
  }

  const writer = new GcalWriter();
  let upserted = 0;
  let removed = 0;

  for (const f of friends ?? []) {
    const myTeams = (follows ?? []).filter((x) => x.friend_id === f.id).map((x) => x.team_code);
    for (const team of myTeams) {
      const g = groupOfTeam.get(team);
      const scenario = g ? scenarioForTeam(team, matchesByGroup.get(g) ?? []) : null;
      const mappingKey = `scenario:${team}`;
      const { data: existing } = await sb
        .from("event_mappings")
        .select("google_event_id, last_synced_hash")
        .eq("friend_id", f.id)
        .eq("match_id", mappingKey)
        .eq("event_kind", "scenario")
        .maybeSingle();

      if (!scenario) {
        if (existing?.google_event_id) {
          await writer.remove(f.calendar_id!, existing.google_event_id).catch(() => {});
          await sb.from("event_mappings").delete().eq("friend_id", f.id).eq("match_id", mappingKey).eq("event_kind", "scenario");
          removed++;
        }
        continue;
      }

      const hash = `${scenario.title}|${scenario.body}`.length + scenario.body; // content-equality check
      if (existing?.last_synced_hash === hash && existing.google_event_id) continue;

      // 9:00 AM crew time on the team's final matchday.
      const day = new Date(scenario.finalKickoffUtc);
      const morning = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 3, 30)); // 09:00 IST
      const eventId = await writer.ensure(f.calendar_id!, existing?.google_event_id ?? null, {
        title: scenario.title,
        description: scenario.body,
        startUtc: morning.toISOString(),
        endUtc: new Date(morning.getTime() + 60 * 60_000).toISOString(),
        matchId: mappingKey,
        colorId: "9",
      });
      await sb.from("event_mappings").upsert({
        match_id: mappingKey,
        friend_id: f.id,
        calendar_id: f.calendar_id!,
        google_event_id: eventId,
        last_synced_hash: hash,
        event_kind: "scenario",
        updated_at: new Date().toISOString(),
      });
      upserted++;
    }
  }
  await sb.from("sync_log").insert({ source: "reconcile", ok: true, detail: { scenarios: { upserted, removed } } });
  return { upserted, removed };
}
