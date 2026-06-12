// Admin payload — verdict-first (Design F4): OK/DEGRADED/DOWN + failing
// subsystem, then per-source sync recency, quota, and the crew with counts.
// Auth: ADMIN_TOKEN via ?t= or x-admin-token header.

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { dayOf } from "@/lib/quota";

function authed(req: NextRequest): boolean {
  const t = req.headers.get("x-admin-token") ?? req.nextUrl.searchParams.get("t");
  return Boolean(process.env.ADMIN_TOKEN) && t === process.env.ADMIN_TOKEN;
}

export async function GET(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const sb = supabase();
    const sources = ["tick", "fdorg-refresh", "reconcile", "picks", "claim"];
    const [lastBySource, quota, friends, mappings] = await Promise.all([
      Promise.all(
        sources.map(async (s) => {
          const { data } = await sb
            .from("sync_log")
            .select("created_at, ok, detail")
            .eq("source", s)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          return { source: s, at: data?.created_at ?? null, ok: data?.ok ?? null };
        }),
      ),
      sb.from("quota_days").select("writes, budget").eq("day_utc", dayOf(Date.now())).maybeSingle(),
      sb.from("friends").select("id, display_name, claimed_at, calendar_id, invite_token"),
      sb.from("event_mappings").select("friend_id"),
    ]);

    const tick = lastBySource.find((s) => s.source === "tick");
    const tickAgeS = tick?.at ? Math.round((Date.now() - Date.parse(tick.at)) / 1000) : null;
    const verdict = tickAgeS === null ? "COLD" : tickAgeS > 900 ? "DOWN" : tickAgeS > 180 ? "DEGRADED" : "OK";
    const failing = verdict === "OK" ? null : "pinger / sync tick";

    const eventCounts = new Map<string, number>();
    for (const m of mappings.data ?? []) {
      eventCounts.set(m.friend_id, (eventCounts.get(m.friend_id) ?? 0) + 1);
    }

    return NextResponse.json({
      verdict,
      failing,
      tickAgeS,
      sources: lastBySource,
      quota: { writes: quota.data?.writes ?? 0, budget: quota.data?.budget ?? null },
      crew: (friends.data ?? []).map((f) => ({
        id: f.id,
        name: f.display_name,
        claimed: Boolean(f.claimed_at),
        calendarReady: Boolean(f.calendar_id),
        events: eventCounts.get(f.id) ?? 0,
      })),
    });
  } catch (e) {
    return NextResponse.json({ verdict: "DOWN", error: String(e).slice(0, 200) }, { status: 500 });
  }
}

// Unclaim/evict (Eng S3): frees the name; their calendar + events are removed
// from our side mappings (the calendar itself is deleted to avoid orphans).
export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const { friendId, action } = await req.json().catch(() => ({}));
    if (action !== "remove" || typeof friendId !== "string") {
      return NextResponse.json({ error: "action=remove + friendId required" }, { status: 422 });
    }
    const sb = supabase();
    const { data: f } = await sb.from("friends").select("calendar_id, display_name").eq("id", friendId).single();
    await sb.from("event_mappings").delete().eq("friend_id", friendId);
    await sb.from("picks").delete().eq("friend_id", friendId);
    await sb.from("follows").delete().eq("friend_id", friendId);
    await sb.from("friends").delete().eq("id", friendId);
    if (f?.calendar_id) {
      const { hasGoogleCreds } = await import("@/lib/gcal");
      if (hasGoogleCreds()) {
        const { calendar: gcal, auth: gauth } = await import("@googleapis/calendar");
        const oauth2 = new gauth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
        oauth2.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
        await gcal({ version: "v3", auth: oauth2 })
          .calendars.delete({ calendarId: f.calendar_id })
          .catch(() => {});
      }
    }
    await sb.from("sync_log").insert({ source: "claim", ok: true, detail: { removed: f?.display_name } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}
