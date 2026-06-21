// Supabase-backed Storage port (serverless-friendly: supabase-js over HTTP).
// Direct pg connections are for scripts only; routes use this.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { FriendTarget, MappingRow, Storage } from "./engine";
import { WINDOW_AFTER_MS, WINDOW_BEFORE_MS } from "./window";
import { dayOf, DEFAULT_DAILY_WRITE_BUDGET } from "./quota";
import type { Match } from "./types";
import { WC26_SERIES } from "./series";

export function supabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing");
  return createClient(url, key, { auth: { persistSession: false } });
}

export function rowToMatch(r: Record<string, any>): Match {
  return {
    id: r.id,
    espnEventId: r.espn_event_id,
    state: r.state,
    kickoffUtc: new Date(r.kickoff_utc).toISOString(),
    stage: r.stage,
    group: r.group_name,
    home: { code: r.home_code, name: r.home_name, placeholder: r.home_placeholder },
    away: { code: r.away_code, name: r.away_name, placeholder: r.away_placeholder },
    score: r.score,
    clock: r.clock,
    lineups: r.lineups,
    scorers: r.scorers,
    venue: r.venue,
    city: r.city,
    venueTzLabel: r.venue_tz_label,
    fetchedAtUtc: r.fetched_at_utc ? new Date(r.fetched_at_utc).toISOString() : new Date(0).toISOString(),
    series: r.series ?? WC26_SERIES,
    label: r.label ?? null,
  };
}

export class SupabaseStorage implements Storage {
  constructor(private sb: SupabaseClient = supabase()) {}

  async matchesInWindow(nowMs: number): Promise<Match[]> {
    const from = new Date(nowMs - WINDOW_AFTER_MS).toISOString();
    const to = new Date(nowMs + WINDOW_BEFORE_MS).toISOString();
    const { data, error } = await this.sb
      .from("matches")
      .select("*")
      .eq("series", WC26_SERIES) // C1 guard: the WC26 engine tick never sees F1 rows
      .gte("kickoff_utc", from)
      .lte("kickoff_utc", to);
    if (error) throw new Error(`matchesInWindow: ${error.message}`);
    return (data ?? []).map(rowToMatch);
  }

  async allKickoffs(): Promise<string[]> {
    const { data, error } = await this.sb.from("matches").select("kickoff_utc").eq("series", WC26_SERIES);
    if (error) throw new Error(`allKickoffs: ${error.message}`);
    return (data ?? []).map((r) => new Date(r.kickoff_utc).toISOString());
  }

  async saveMatch(m: Match): Promise<void> {
    const { error } = await this.sb
      .from("matches")
      .update({
        state: m.state,
        score: m.score,
        clock: m.clock,
        lineups: m.lineups,
        scorers: m.scorers,
        fetched_at_utc: m.fetchedAtUtc,
        updated_at: new Date().toISOString(),
      })
      .eq("id", m.id);
    if (error) throw new Error(`saveMatch: ${error.message}`);
  }

  async targetsFor(matchId: string, homeCode: string, awayCode: string, stage: string): Promise<FriendTarget[]> {
    // Knockout matches are everyone's matches (auto-added).
    if (stage !== "GROUP") {
      const { data, error } = await this.sb.from("friends").select("id, calendar_id, timezone").not("calendar_id", "is", null);
      if (error) throw new Error(`targetsFor all: ${error.message}`);
      return (data ?? []).map((f) => ({ friendId: f.id, calendarId: f.calendar_id!, timezone: f.timezone }));
    }
    const [picks, follows] = await Promise.all([
      this.sb.from("picks").select("friend_id, friends!inner(id, calendar_id, timezone)").eq("match_id", matchId),
      this.sb.from("follows").select("friend_id, friends!inner(id, calendar_id, timezone)").in("team_code", [homeCode, awayCode]),
    ]);
    if (picks.error) throw new Error(`targetsFor picks: ${picks.error.message}`);
    if (follows.error) throw new Error(`targetsFor follows: ${follows.error.message}`);
    const out = new Map<string, FriendTarget>();
    for (const r of [...(picks.data ?? []), ...(follows.data ?? [])] as any[]) {
      const cal = r.friends?.calendar_id;
      if (cal) out.set(r.friend_id, { friendId: r.friend_id, calendarId: cal, timezone: r.friends?.timezone });
    }
    return [...out.values()];
  }

  async mapping(matchId: string, friendId: string): Promise<MappingRow> {
    const { data, error } = await this.sb
      .from("event_mappings")
      .select("google_event_id, last_synced_hash, last_applied_fetched_at")
      .eq("match_id", matchId)
      .eq("friend_id", friendId)
      .eq("event_kind", "match")
      .maybeSingle();
    if (error) throw new Error(`mapping: ${error.message}`);
    return {
      googleEventId: data?.google_event_id ?? null,
      lastSyncedHash: data?.last_synced_hash ?? null,
      lastAppliedFetchedAt: data?.last_applied_fetched_at ?? null,
    };
  }

  async saveMapping(matchId: string, friendId: string, row: MappingRow): Promise<void> {
    // calendar_id is denormalized into the mapping for recovery; fetch from friends.
    const { data: f } = await this.sb.from("friends").select("calendar_id").eq("id", friendId).single();
    const { error } = await this.sb.from("event_mappings").upsert({
      match_id: matchId,
      friend_id: friendId,
      calendar_id: f?.calendar_id ?? "",
      google_event_id: row.googleEventId,
      last_synced_hash: row.lastSyncedHash,
      last_applied_fetched_at: row.lastAppliedFetchedAt,
      event_kind: "match",
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(`saveMapping: ${error.message}`);
  }

  async addWrites(n: number, nowMs: number): Promise<void> {
    if (n === 0) return;
    const day = dayOf(nowMs);
    // Read-modify-write is fine here: ticks are lease-serialized per shard,
    // and the budget is advisory with 20% headroom before lockout.
    const { data } = await this.sb.from("quota_days").select("writes").eq("day_utc", day).maybeSingle();
    const { error } = await this.sb.from("quota_days").upsert({
      day_utc: day,
      writes: (data?.writes ?? 0) + n,
      budget: DEFAULT_DAILY_WRITE_BUDGET,
    });
    if (error) throw new Error(`addWrites: ${error.message}`);
  }

  async log(entry: Record<string, unknown>): Promise<void> {
    await this.sb.from("sync_log").insert({ source: "tick", ok: true, detail: entry });
  }
}
