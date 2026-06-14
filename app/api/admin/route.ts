// Admin payload — verdict-first (Design F4): OK/DEGRADED/DOWN + failing
// subsystem, then per-source sync recency, quota, and the crew with counts.
// Auth: ADMIN_TOKEN via ?t= or x-admin-token header.

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { dayOf } from "@/lib/quota";
import { MAX_FRIENDS } from "@/lib/config";
import { charm } from "@/lib/charms";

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
      sb.from("friends").select("id, display_name, claimed_at, calendar_id, invite_token").order("claimed_at", { ascending: true, nullsFirst: false }),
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

    // Hall of Fame status (migration-safe): which crew are inducted.
    const inducted = new Set<string>();
    const hof = await sb.from("friends").select("id, evangelist_at").not("evangelist_at", "is", null);
    if (!hof.error) for (const f of hof.data ?? []) inducted.add(f.id);

    // F1 demand probe tally (migration-safe): the number behind the June-22 gate.
    let wantsF1 = 0;
    const f1c = await sb.from("series_votes").select("*", { count: "exact", head: true }).eq("series", "f1");
    if (!f1c.error) wantsF1 = f1c.count ?? 0;

    return NextResponse.json({
      verdict,
      failing,
      tickAgeS,
      cap: MAX_FRIENDS,
      wantsF1,
      sources: lastBySource,
      quota: { writes: quota.data?.writes ?? 0, budget: quota.data?.budget ?? null },
      crew: (friends.data ?? []).map((f, i) => ({
        id: f.id,
        name: f.display_name,
        charm: charm(i),
        claimed: Boolean(f.claimed_at),
        calendarReady: Boolean(f.calendar_id),
        events: eventCounts.get(f.id) ?? 0,
        evangelist: inducted.has(f.id),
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
    const { friendId, action, message } = await req.json().catch(() => ({}));

    // 📣 Broadcast: a message from the gaffer's laptop to every crew calendar.
    // Synthetic event starting in ~2 min -> "at time of event" notifications fire.
    if (action === "broadcast") {
      const text = typeof message === "string" ? message.replace(/[<>]/g, "").trim().slice(0, 80) : "";
      if (text.length < 2) return NextResponse.json({ error: "message too short" }, { status: 422 });
      const { hasGoogleCreds, GcalWriter } = await import("@/lib/gcal");
      if (!hasGoogleCreds()) return NextResponse.json({ error: "google not connected" }, { status: 409 });
      const sb2 = supabase();
      const { data: crew } = await sb2.from("friends").select("id, calendar_id").not("calendar_id", "is", null);
      const writer = new GcalWriter();
      const startMs = Date.now() + 2 * 60_000;
      let sent = 0;
      let lastError: string | null = null;
      for (const f of crew ?? []) {
        try {
          await writer.ensure(f.calendar_id!, null, {
            title: `📣 ${text}`,
            description: "From the WC26 crew calendar gaffer.",
            startUtc: new Date(startMs).toISOString(),
            endUtc: new Date(startMs + 25 * 60_000).toISOString(),
            matchId: `broadcast:${startMs}`,
            colorId: "4",
          });
          sent++;
        } catch (err) {
          lastError = String((err as Error)?.message ?? err).slice(0, 200);
        }
      }
      await sb2.from("sync_log").insert({ source: "claim", ok: true, detail: { broadcast: text, sent } });
      return NextResponse.json({ ok: sent > 0, sent, firesAt: new Date(startMs).toISOString(), ...(lastError ? { lastError } : {}) });
    }

    // 🏆 Hall of Fame induct/uninduct (creator loop). Honor system: the founder
    // verifies the tagged story, then taps Induct. evangelist_at orders the rank.
    if (action === "induct" || action === "uninduct") {
      if (typeof friendId !== "string") return NextResponse.json({ error: "friendId required" }, { status: 422 });
      const sb3 = supabase();
      const { error } = await sb3
        .from("friends")
        .update({ evangelist_at: action === "induct" ? new Date().toISOString() : null })
        .eq("id", friendId);
      if (error) {
        return NextResponse.json(
          { error: "Hall of Fame needs the evangelist_at column — run migration 002 in the Supabase SQL editor." },
          { status: 409 },
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (action !== "remove" || typeof friendId !== "string") {
      return NextResponse.json({ error: "action=remove|broadcast|induct|uninduct required" }, { status: 422 });
    }
    const sb = supabase();
    const { data: f } = await sb.from("friends").select("calendar_id, display_name").eq("id", friendId).single();

    // Delete the Google calendar FIRST: if this friend just joined/built, a
    // background reconcile may still be fanning events into their calendar.
    // Killing the calendar stops new event_mappings from being created, which
    // would otherwise FK-block the friend delete below.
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

    // event_mappings/picks/follows reference friends(id) WITHOUT cascade, so a
    // racing reconcile re-inserting event_mappings between our child-delete and
    // the friend-delete leaves the friend FK-blocked. Retry until the friend row
    // is actually gone; surface a real error instead of a false ok (the old bug:
    // the friend delete error was swallowed and the route returned ok:true).
    let delErr: { message: string } | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      await sb.from("event_mappings").delete().eq("friend_id", friendId);
      await sb.from("picks").delete().eq("friend_id", friendId);
      await sb.from("follows").delete().eq("friend_id", friendId);
      await sb.from("series_votes").delete().eq("friend_id", friendId);
      const res = await sb.from("friends").delete().eq("id", friendId);
      delErr = res.error;
      if (!delErr) break;
    }
    if (delErr) {
      return NextResponse.json({ error: `evict didn't complete (try again in a moment): ${delErr.message}` }, { status: 409 });
    }

    await sb.from("sync_log").insert({ source: "claim", ok: true, detail: { removed: f?.display_name } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}
