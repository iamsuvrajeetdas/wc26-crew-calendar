// Post-hoc enrichment: matches that finished while no tick was running get
// healed by the fixture refresh with state+score only. ESPN's summary works
// retroactively — backfill lineups + scorers so the diary entry is complete.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchSummary } from "./sources/espn-source";

export async function backfillFinals(sb: SupabaseClient, nowMs: number): Promise<number> {
  const since = new Date(nowMs - 72 * 3600_000).toISOString();
  const { data } = await sb
    .from("matches")
    .select("id, espn_event_id, lineups, scorers")
    .eq("state", "final")
    .not("espn_event_id", "is", null)
    .gte("kickoff_utc", since)
    .or("lineups.is.null,scorers.is.null");
  let enriched = 0;
  for (const m of data ?? []) {
    const extra = await fetchSummary(m.espn_event_id as string);
    if (!extra) continue;
    const fields: Record<string, unknown> = {};
    if (!m.lineups && extra.lineups) fields.lineups = extra.lineups;
    if (!m.scorers && extra.scorers) fields.scorers = extra.scorers;
    if (Object.keys(fields).length === 0) continue;
    fields.updated_at = new Date().toISOString();
    const { error } = await sb.from("matches").update(fields).eq("id", m.id);
    if (!error) enriched++;
  }
  if (enriched > 0) await sb.from("sync_log").insert({ source: "reconcile", ok: true, detail: { backfilled: enriched } });
  return enriched;
}
