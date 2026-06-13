// Public mini-scoreboard for the hype banner: live matches + next kickoff.
// Reads OUR db (no upstream calls) — safe to poll from every visitor.

import { NextResponse } from "next/server";
import { supabase } from "@/lib/db";

// Must be dynamic: "next kickoff" and live state are computed from `now` on
// every request. Any caching freezes the clock (showed a 12h-stale CAN-BIH
// as "next" once). The countdown is time-sensitive — never cache it.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const sb = supabase();
    const nowIso = new Date().toISOString();
    const [live, next] = await Promise.all([
      sb
        .from("matches")
        .select("home_code, away_code, score, clock, state")
        .in("state", ["live", "extra_time", "penalties"])
        .limit(4),
      sb
        .from("matches")
        .select("home_code, away_code, kickoff_utc, group_name, stage")
        .gte("kickoff_utc", nowIso)
        .order("kickoff_utc")
        .limit(1)
        .maybeSingle(),
    ]);
    return NextResponse.json({ live: live.data ?? [], next: next.data ?? null });
  } catch {
    return NextResponse.json({ live: [], next: null });
  }
}
