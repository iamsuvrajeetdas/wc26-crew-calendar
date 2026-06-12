// Fixture refresh from football-data.org — the TERMINAL authority (Eng A3).
// Heals matches whose windows passed without a tick (final states + scores),
// applies kickoff changes, and resolves knockout placeholders to real teams
// as the bracket fills in. Never regresses: terminal states only ever move
// forward; live/transient state stays ESPN's job inside the window.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchFixtures, fdStatusToState } from "./adapters/fdorg";

const REFRESH_EVERY_MS = 3 * 3600_000;

export async function fixtureRefreshDue(sb: SupabaseClient, nowMs: number): Promise<boolean> {
  const { data } = await sb
    .from("sync_log")
    .select("created_at")
    .eq("source", "fdorg-refresh")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return true;
  if (nowMs - Date.parse(data.created_at) > REFRESH_EVERY_MS) return true;
  // Fresh-final detector: a match that JUST finished means standings/bracket
  // may have moved — refresh now, not in 3h (knockout slots resolve fast).
  const { data: justFinal } = await sb
    .from("matches")
    .select("id, updated_at")
    .eq("state", "final")
    .gt("updated_at", new Date(nowMs - 45 * 60_000).toISOString())
    .limit(1);
  if ((justFinal?.length ?? 0) > 0 && nowMs - Date.parse(data.created_at) > 10 * 60_000) return true;

  // Stuck detector: any non-terminal match whose window is long gone forces a refresh.
  const { data: stuck } = await sb
    .from("matches")
    .select("id")
    .not("state", "in", '("final","postponed","abandoned")')
    .lt("kickoff_utc", new Date(nowMs - 4 * 3600_000).toISOString())
    .limit(1);
  return (stuck?.length ?? 0) > 0;
}

export async function refreshFixturesFromFd(
  sb: SupabaseClient,
  nowMs: number,
): Promise<{ finalized: number; updated: number; placeholdersResolved: number } | { skipped: string }> {
  const key = process.env.FD_API_KEY;
  if (!key) return { skipped: "no FD_API_KEY" };
  const res = await fetchFixtures(key);
  if (!res.ok) {
    await sb.from("sync_log").insert({ source: "fdorg-refresh", ok: false, detail: { httpStatus: res.httpStatus, schemaError: res.schemaError?.slice(0, 200) } });
    return { skipped: res.schemaError ? "schema drift" : `http ${res.httpStatus}` };
  }

  let finalized = 0;
  let updated = 0;
  let placeholdersResolved = 0;
  const nowIso = new Date(nowMs).toISOString();

  // Which matches are placeholders BEFORE this refresh (bracket-resolution glue).
  const { data: pre } = await sb
    .from("matches")
    .select("id")
    .or("home_placeholder.eq.true,away_placeholder.eq.true");
  const wasPlaceholder = new Set((pre ?? []).map((r) => r.id as string));

  for (const m of res.data!) {
    const id = String(m.id);
    const fdState = fdStatusToState(m.status);
    const fields: Record<string, unknown> = {};

    // Kickoff changes (rescheduled) + bracket resolution (placeholder -> team).
    fields.kickoff_utc = m.utcDate;
    if (m.homeTeam.name && wasPlaceholder.has(id)) placeholdersResolved++;
    if (m.homeTeam.name) {
      fields.home_code = m.homeTeam.tla ?? m.homeTeam.name.slice(0, 3).toUpperCase();
      fields.home_name = m.homeTeam.name;
      fields.home_placeholder = false;
    }
    if (m.awayTeam.name) {
      fields.away_code = m.awayTeam.tla ?? m.awayTeam.name.slice(0, 3).toUpperCase();
      fields.away_name = m.awayTeam.name;
      fields.away_placeholder = false;
    }

    // Terminal authority: set final/postponed/abandoned + score; never regress.
    if (fdState === "final" || fdState === "postponed" || fdState === "abandoned") {
      fields.state = fdState;
      if (fdState === "final" && m.score.fullTime.home !== null) {
        fields.score = {
          home: m.score.fullTime.home,
          away: m.score.fullTime.away,
          ...(m.score.duration === "PENALTY_SHOOTOUT" && m.score.penalties
            ? { pens: { home: m.score.penalties.home, away: m.score.penalties.away }, aet: true }
            : m.score.duration === "EXTRA_TIME"
              ? { aet: true }
              : {}),
        };
        fields.clock = null;
      }
      fields.fetched_at_utc = nowIso;
      const { error, count } = await sb
        .from("matches")
        .update(fields, { count: "exact" })
        .eq("id", id)
        .neq("state", fdState); // idempotent: skip already-correct rows
      if (!error && (count ?? 0) > 0) finalized++;
      continue;
    }

    // Non-terminal: only structural updates (kickoff/teams), never touch state/score —
    // the ESPN layer owns transient data inside the window.
    const { error, count } = await sb.from("matches").update(fields, { count: "exact" }).eq("id", id);
    if (!error && (count ?? 0) > 0) updated++;
  }

  await sb.from("sync_log").insert({ source: "fdorg-refresh", ok: true, detail: { finalized, updated, placeholdersResolved } });
  return { finalized, updated, placeholdersResolved };
}
