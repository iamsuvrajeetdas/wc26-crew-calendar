// Done-page payload: calendar readiness + the friend's next upcoming pick/follow
// (the verify step + first-alert expectation line).

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { friendByToken } from "@/lib/friends";
import { ensureFriendCalendar } from "@/lib/calendar";
import { fullReconcileFriend } from "@/lib/reconcile";

export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get("token") ?? "";
    const friend = await friendByToken(token);
    if (!friend) return NextResponse.json({ error: "bad token" }, { status: 403 });

    // Backfill: friends who claimed before Google creds existed get their
    // calendar created on the next done-page visit (idempotent, fire-and-forget).
    if (!friend.calendar_id) {
      ensureFriendCalendar(friend.id, friend.display_name)
        .then((id) => (id ? fullReconcileFriend(friend.id) : null))
        .catch(() => {});
    }

    const sb = supabase();
    const [{ data: picks }, { data: follows }] = await Promise.all([
      sb.from("picks").select("match_id").eq("friend_id", friend.id),
      sb.from("follows").select("team_code").eq("friend_id", friend.id),
    ]);
    const pickIds = (picks ?? []).map((p) => p.match_id);
    const codes = (follows ?? []).map((f) => f.team_code);

    const ors = [
      "stage.neq.GROUP",
      pickIds.length ? `id.in.(${pickIds.join(",")})` : null,
      codes.length ? `home_code.in.(${codes.join(",")})` : null,
      codes.length ? `away_code.in.(${codes.join(",")})` : null,
    ].filter(Boolean);

    let nextPick = null;
    {
      const { data } = await sb
        .from("matches")
        .select("home_code, away_code, kickoff_utc")
        .or(ors.join(","))
        .gte("kickoff_utc", new Date().toISOString())
        .order("kickoff_utc")
        .limit(1)
        .maybeSingle();
      nextPick = data;
    }

    return NextResponse.json({
      name: friend.display_name,
      calendarReady: Boolean(friend.calendar_id),
      calendarId: friend.calendar_id,
      nextPick,
      counts: { picks: pickIds.length, follows: codes.length },
    });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}
