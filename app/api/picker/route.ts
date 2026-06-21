// Picker payload: matches (UTC times — client renders local), 48 teams grouped,
// the friend's current picks/follows. Token-gated.

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { friendByToken } from "@/lib/friends";
import { isValidTz } from "@/lib/crewtz";
import { WC26_SERIES } from "@/lib/series";

export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get("token") ?? req.cookies.get("wc26_token")?.value ?? "";
    const friend = await friendByToken(token);
    if (!friend) return NextResponse.json({ error: "bad token" }, { status: 403 });

    const sb = supabase();
    // Silent timezone backfill — friend's browser sends its zone; store if new.
    const tz = req.nextUrl.searchParams.get("tz");
    if (isValidTz(tz)) {
      sb.from("friends").update({ timezone: tz }).eq("id", friend.id).then(() => {}, () => {});
    }
    const [matches, picks, follows] = await Promise.all([
      sb
        .from("matches")
        .select("id, kickoff_utc, stage, group_name, home_code, home_name, home_placeholder, away_code, away_name, away_placeholder, state, venue, city, score")
        .eq("series", WC26_SERIES) // C1 guard: the WC26 picker only shows soccer matches
        .order("kickoff_utc"),
      sb.from("picks").select("match_id").eq("friend_id", friend.id),
      sb.from("follows").select("team_code").eq("friend_id", friend.id),
    ]);
    if (matches.error) throw new Error(matches.error.message);

    // 48 teams from group-stage rows (placeholders excluded), grouped A-L.
    const teams = new Map<string, { code: string; name: string; group: string }>();
    for (const m of matches.data ?? []) {
      if (m.stage !== "GROUP") continue;
      if (!m.home_placeholder) teams.set(m.home_code, { code: m.home_code, name: m.home_name, group: m.group_name ?? "" });
      if (!m.away_placeholder) teams.set(m.away_code, { code: m.away_code, name: m.away_name, group: m.group_name ?? "" });
    }

    return NextResponse.json({
      name: friend.display_name,
      calendarReady: Boolean(friend.calendar_id),
      matches: matches.data,
      teams: [...teams.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name)),
      picks: (picks.data ?? []).map((p) => p.match_id),
      follows: (follows.data ?? []).map((f) => f.team_code),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}
