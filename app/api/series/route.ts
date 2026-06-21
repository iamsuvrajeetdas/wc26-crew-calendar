// Per-friend series opt-out. F1 is added to everyone's calendar by default;
// this is how a friend unchecks it (or re-checks it). Token-gated.
//   GET  ?token=…            -> { f1Hidden }
//   POST ?token=… {series,hidden} -> toggle + immediately reconcile that friend

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { friendByToken } from "@/lib/friends";
import { F1_SERIES, OPTIONAL_SERIES } from "@/lib/series";
import { FLAGS } from "@/lib/flags";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? req.cookies.get("wc26_token")?.value ?? "";
  const friend = await friendByToken(token);
  if (!friend) return NextResponse.json({ error: "bad token" }, { status: 403 });
  const sb = supabase();
  const { data } = await sb.from("friend_series_hidden").select("series").eq("friend_id", friend.id);
  const hidden = new Set((data ?? []).map((r) => r.series));
  const f1Hidden = hidden.has(F1_SERIES);

  // "F1 belongs to this friend" = they have F1 events OR have opted out of them.
  // During the pilot, only fanned-out friends qualify, so the toggle never claims
  // F1 is on a calendar that doesn't have it. (The opt-out row keeps the toggle
  // visible after hiding, so a pilot friend can always un-hide.)
  const { count } = await sb
    .from("event_mappings")
    .select("*", { count: "exact", head: true })
    .eq("friend_id", friend.id)
    .eq("event_kind", "f1");
  const f1OnCalendar = (count ?? 0) > 0;

  return NextResponse.json({
    f1Built: FLAGS.f1(), // F1 exists at all (kills the stale "not built yet" upvote probe)
    f1Available: FLAGS.f1() && (f1OnCalendar || f1Hidden), // show the opt-out toggle
    f1Hidden,
  });
}

export async function POST(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? req.cookies.get("wc26_token")?.value ?? "";
  const friend = await friendByToken(token);
  if (!friend) return NextResponse.json({ error: "bad token" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const series = String(body.series ?? "");
  const hidden = Boolean(body.hidden);
  if (!OPTIONAL_SERIES.includes(series as (typeof OPTIONAL_SERIES)[number])) {
    return NextResponse.json({ error: "unknown series" }, { status: 400 });
  }

  const sb = supabase();
  if (hidden) {
    await sb.from("friend_series_hidden").upsert({ friend_id: friend.id, series });
  } else {
    await sb.from("friend_series_hidden").delete().eq("friend_id", friend.id).eq("series", series);
  }

  // Reflect immediately in the calendar (add or strip the F1 events for this friend).
  if (series === F1_SERIES && FLAGS.f1()) {
    const { reconcileF1Friend } = await import("@/lib/reconcile-f1");
    reconcileF1Friend(friend.id).catch(() => {}); // fire-and-forget; UI returns now
  }

  return NextResponse.json({ ok: true, series, hidden });
}
