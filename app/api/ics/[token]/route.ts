// Per-friend ICS export (accepted expansion E3): degraded mode for non-Google
// friends + the emergency fallback. No fresh lineups/live titles — documented.

import { NextRequest, NextResponse } from "next/server";
import { supabase, rowToMatch } from "@/lib/db";
import { friendByToken } from "@/lib/friends";
import { renderTitle } from "@/lib/render";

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
    return [
      "BEGIN:VEVENT",
      `UID:wc26-${m.id}-${friend.id}@wc26crew`,
      `DTSTAMP:${dt(new Date().toISOString())}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${icsEscape(renderTitle(m))}`,
      loc ? `LOCATION:${icsEscape(loc)}` : null,
      "DESCRIPTION:Live lineups/scores not available in the .ics version — use the Google Calendar link for the full experience.",
      "END:VEVENT",
    ]
      .filter(Boolean)
      .join("\r\n");
  });

  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//wc26crew//EN",
    `X-WR-CALNAME:WC26 — ${icsEscape(friend.display_name)}`,
    ...events,
    "END:VCALENDAR",
  ].join("\r\n");

  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="wc26-${friend.display_name.toLowerCase()}.ics"`,
    },
  });
}
