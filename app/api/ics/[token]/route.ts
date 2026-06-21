// Per-friend ICS feed. Two roles:
//  1. The native Apple Calendar path — subscribed via webcal:// (no Content-
//     Disposition), with VALARM reminders baked in so alerts fire natively
//     without the Google syncselect dance. Live titles refresh on Apple's own
//     (slow) subscription cadence — documented tradeoff.
//  2. The emergency download fallback — same URL with ?dl=1 forces a file.

import { NextRequest, NextResponse } from "next/server";
import { supabase, rowToMatch } from "@/lib/db";
import { friendByToken } from "@/lib/friends";
import { renderTitle } from "@/lib/render";
import { WC26_SERIES } from "@/lib/series";

export const dynamic = "force-dynamic"; // always serve a fresh feed

function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

function dt(iso: string): string {
  return iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const friend = await friendByToken(token);
  if (!friend) return new NextResponse("not found", { status: 404 });

  const sb = supabase();
  const [{ data: picks }, { data: follows }] = await Promise.all([
    sb.from("picks").select("match_id").eq("friend_id", friend.id),
    sb.from("follows").select("team_code").eq("friend_id", friend.id),
  ]);
  const pickIds = (picks ?? []).map((p) => p.match_id);
  const codes = (follows ?? []).map((f) => f.team_code);

  const { data: rows } = await sb
    .from("matches")
    .select("*")
    .eq("series", WC26_SERIES) // C1 guard: the WC26 ICS feed never emits F1 events
    .or(
      [
        "stage.neq.GROUP",
        pickIds.length ? `id.in.(${pickIds.join(",")})` : null,
        codes.length ? `home_code.in.(${codes.join(",")})` : null,
        codes.length ? `away_code.in.(${codes.join(",")})` : null,
      ]
        .filter(Boolean)
        .join(","),
    )
    .order("kickoff_utc");

  const events = (rows ?? []).map(rowToMatch).map((m) => {
    const start = dt(m.kickoffUtc);
    const end = dt(new Date(Date.parse(m.kickoffUtc) + 105 * 60_000).toISOString());
    const loc = [m.venue, m.city].filter(Boolean).join(", ");
    const title = renderTitle(m);
    return [
      "BEGIN:VEVENT",
      `UID:wc26-${m.id}-${friend.id}@wc26crew`,
      `DTSTAMP:${dt(new Date().toISOString())}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${icsEscape(title)}`,
      loc ? `LOCATION:${icsEscape(loc)}` : null,
      "DESCRIPTION:Reminders are on (1h before + kickoff). The live score in the title refreshes when your calendar syncs — for second-by-second, use the Google Calendar link.",
      // Native reminders so Apple Calendar fires alerts without any setup.
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT1H",
      `DESCRIPTION:${icsEscape(title)} — lineups soon`,
      "END:VALARM",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:PT0S",
      `DESCRIPTION:${icsEscape(title)} — kickoff`,
      "END:VALARM",
      "END:VEVENT",
    ]
      .filter(Boolean)
      .join("\r\n");
  });

  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//wc26crew//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:WC26 — ${icsEscape(friend.display_name)}`,
    // Nudge subscription clients to re-fetch more often (Apple decides finally).
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
    "X-PUBLISHED-TTL:PT15M",
    ...events,
    "END:VCALENDAR",
  ].join("\r\n");

  // ?dl=1 forces a download; otherwise serve inline so webcal:// subscribes.
  const download = req.nextUrl.searchParams.has("dl");
  const headers: Record<string, string> = {
    "Content-Type": "text/calendar; charset=utf-8",
    "Cache-Control": "public, max-age=300",
  };
  if (download) {
    headers["Content-Disposition"] = `attachment; filename="wc26-${friend.display_name.toLowerCase()}.ics"`;
  }
  return new NextResponse(body, { headers });
}
