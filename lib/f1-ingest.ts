// F1 ingest: Jolpica season feed -> `matches` rows (series='f1'). Idempotent
// upsert by synthetic id + feed-reconciliation (a session dropped from the feed
// is deleted, H4). Stays entirely in the F1 lane — never touches WC26 rows.
// Flag-gated by the caller (FLAGS.f1).

import { supabase } from "./db";
import { fetchF1Season, type F1Session } from "./adapters/jolpica";

function sessionToRow(s: F1Session): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    id: s.id,
    series: "f1",
    state: "scheduled", // F1 sessions never go "live" in our model (no free live feed)
    kickoff_utc: s.kickoffUtc,
    stage: s.sessionCode, // RACE | QUALIFYING | SPRINT | SPRINT_QUALIFYING | FP1..FP3
    group_name: s.roundLabel, // "Round 8"
    label: s.gp, // "Austrian GP"
    venue: s.circuit, // "Red Bull Ring"
    city: s.country, // "Austria"
    home_code: "", // NOT NULL columns, unused on the F1 lane
    home_name: "",
    away_code: "",
    away_name: "",
    fetched_at_utc: now,
    updated_at: now,
  };
}

const F1_INGEST_INTERVAL_MS = 6 * 60 * 60 * 1000; // schedule rarely changes; 6h is plenty

/** F1 ingest is due if it's never run or last ran >6h ago — independent of any match window. */
export async function f1RefreshDue(sb: ReturnType<typeof supabase>, nowMs: number): Promise<boolean> {
  const { data } = await sb
    .from("sync_log")
    .select("created_at")
    .eq("source", "f1-ingest")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.created_at) return true;
  return nowMs - new Date(data.created_at).getTime() > F1_INGEST_INTERVAL_MS;
}

export async function ingestF1(
  year: number,
): Promise<{ upserted: number; deleted: number } | { skipped: string }> {
  const res = await fetchF1Season(year);
  if (!res.ok || !res.data) return { skipped: res.schemaError ?? "fetch failed" };
  const sessions = res.data;
  const sb = supabase();

  const rows = sessions.map(sessionToRow);
  if (rows.length) {
    const { error } = await sb.from("matches").upsert(rows);
    if (error) return { skipped: `upsert: ${error.message}` };
  }

  // Feed-reconciliation: drop any F1 row no longer in the feed (cancelled session).
  let deleted = 0;
  const ids = sessions.map((s) => s.id);
  if (ids.length) {
    const stale = await sb.from("matches").select("id").eq("series", "f1").not("id", "in", `(${ids.join(",")})`);
    const staleIds = (stale.data ?? []).map((r) => r.id as string);
    if (staleIds.length) {
      await sb.from("matches").delete().in("id", staleIds);
      deleted = staleIds.length;
      // Orphaned calendar events for these are cleaned by the per-friend F1 reconcile.
    }
  }

  await sb.from("sync_log").insert({ source: "f1-ingest", ok: true, detail: { upserted: rows.length, deleted } });
  return { upserted: rows.length, deleted };
}
