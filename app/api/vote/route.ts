// F1 demand probe — one tap on the done page records (or toggles off) a vote
// for the next series. Token-gated like /api/picks; the unique(friend_id,series)
// constraint makes it inherently idempotent and inflation-proof. Deliberately
// NOT folded into /api/picks (that path carries maxDuration=300 + a full Google
// reconcile — a one-tap vote must stay light).

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { friendByToken } from "@/lib/friends";
import { isKnownSeries } from "@/lib/votes";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body.token === "string" ? body.token : (req.cookies.get("wc26_token")?.value ?? "");
    const friend = await friendByToken(token);
    if (!friend) return NextResponse.json({ error: "bad token" }, { status: 403 });

    const series = body.series;
    if (!isKnownSeries(series)) return NextResponse.json({ error: "unknown series" }, { status: 422 });

    const sb = supabase();
    // Migration-safe: the deploy can land before migration 003 runs. Probe the
    // table once; on a missing-relation error, degrade to a friendly 409 instead
    // of 500-ing the button (mirrors the admin induct guard for evangelist_at).
    const existing = await sb
      .from("series_votes")
      .select("friend_id")
      .eq("friend_id", friend.id)
      .eq("series", series)
      .maybeSingle();
    if (existing.error) {
      return NextResponse.json(
        { error: "voting needs the series_votes table — run migration 003." },
        { status: 409 },
      );
    }

    // Toggle: undo if already voted, else record. unique(friend_id,series) caps
    // each friend at one vote regardless of races.
    const voted = Boolean(existing.data);
    if (voted) {
      await sb.from("series_votes").delete().eq("friend_id", friend.id).eq("series", series);
    } else {
      await sb.from("series_votes").insert({ friend_id: friend.id, series });
    }

    const { count } = await sb
      .from("series_votes")
      .select("*", { count: "exact", head: true })
      .eq("series", series);
    return NextResponse.json({ ok: true, voted: !voted, count: count ?? 0 });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}
