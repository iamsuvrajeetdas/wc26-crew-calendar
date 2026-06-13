// Save picks + follows (idempotent, desired-state). Deselected picks are
// deleted; the reconciler removes their events on the next tick.

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { friendByToken } from "@/lib/friends";
import { fullReconcileFriend } from "@/lib/reconcile";
import { ensureFriendCalendar } from "@/lib/calendar";

// Heaviest user-facing path: first save provisions the Google calendar + writes
// every picked/followed/knockout event (35-200+ serial Google API calls) before
// responding, so the done page can truthfully say "I see it." Give it the full
// window (the background cron/sync route already uses 300) — without this the
// implicit default could 504 a heavy selection and leave a half-built calendar.
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body.token === "string" ? body.token : (req.cookies.get("wc26_token")?.value ?? "");
    const friend = await friendByToken(token);
    if (!friend) return NextResponse.json({ error: "bad token" }, { status: 403 });

    const sb = supabase();
    const picks: string[] = Array.isArray(body.picks) ? body.picks.map(String).slice(0, 200) : [];
    const follows: string[] = Array.isArray(body.follows) ? body.follows.map(String).slice(0, 48) : [];

    // Validate against the real fixture set (422 on unknown ids — Design F2 stale-page case).
    const { data: validMatches } = await sb.from("matches").select("id").in("id", picks.length ? picks : ["-"]);
    const validIds = new Set((validMatches ?? []).map((m) => m.id));
    const badPicks = picks.filter((p) => !validIds.has(p));
    if (badPicks.length) return NextResponse.json({ error: "unknown match ids", badPicks }, { status: 422 });

    // Desired-state sync: delete deselected, upsert selected.
    const del1 = picks.length
      ? sb.from("picks").delete().eq("friend_id", friend.id).not("match_id", "in", `(${picks.join(",")})`)
      : sb.from("picks").delete().eq("friend_id", friend.id);
    await del1;
    if (picks.length) {
      const { error } = await sb.from("picks").upsert(picks.map((match_id) => ({ friend_id: friend.id, match_id })));
      if (error) throw new Error(error.message);
    }

    const del2 = follows.length
      ? sb.from("follows").delete().eq("friend_id", friend.id).not("team_code", "in", `(${follows.map((f) => `"${f.replace(/[^A-Z0-9]/gi, "")}"`).join(",")})`)
      : sb.from("follows").delete().eq("friend_id", friend.id);
    await del2;
    if (follows.length) {
      const { error } = await sb.from("follows").upsert(follows.map((team_code) => ({ friend_id: friend.id, team_code })));
      if (error) throw new Error(error.message);
    }

    // Next-pick info for the done page ("Your first alert: ...").
    const { data: next } = await sb
      .from("matches")
      .select("home_code, away_code, kickoff_utc")
      .in("id", picks.length ? picks : ["-"])
      .gte("kickoff_utc", new Date().toISOString())
      .order("kickoff_utc")
      .limit(1)
      .maybeSingle();

    // Make it real, right now: ensure the calendar exists, then write every
    // picked/followed match into it before responding (the picker shows
    // "Building your calendar…" during exactly this).
    let reconcile: unknown = null;
    try {
      await ensureFriendCalendar(friend.id, friend.display_name);
      reconcile = await fullReconcileFriend(friend.id);
    } catch (err) {
      reconcile = { skipped: String(err).slice(0, 120) };
    }

    await sb.from("sync_log").insert({ source: "picks", ok: true, detail: { friend: friend.id, picks: picks.length, follows: follows.length, reconcile } });
    // Re-check after provisioning — friend.calendar_id was read pre-ensure.
    const { data: fresh } = await sb.from("friends").select("calendar_id").eq("id", friend.id).single();
    return NextResponse.json({
      ok: true,
      counts: { picks: picks.length, follows: follows.length },
      calendarReady: Boolean(fresh?.calendar_id),
      nextPick: next ?? null,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}
