// Per-friend calendar provisioning. Created ON DEMAND at name-claim (flow
// change 2026-06-12: friends type their name; no pre-seeded grid, so no
// pre-creation pool). Public-readable + ?cid= subscribe link (Design spec
// §Calendar sharing mechanism). No-op (null) until Google creds exist —
// the done page shows "being prepared" and a later claim/picks/tick retries.

import { calendar as gcal, auth as gauth } from "@googleapis/calendar";
import { hasGoogleCreds } from "./gcal";
import { supabase } from "./db";

function client() {
  const oauth2 = new gauth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  oauth2.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
  return gcal({ version: "v3", auth: oauth2 });
}

/** Idempotent: returns existing calendar_id or creates calendar + public ACL + welcome event. */
export async function ensureFriendCalendar(friendId: string, displayName: string): Promise<string | null> {
  const sb = supabase();
  const { data: f } = await sb.from("friends").select("calendar_id").eq("id", friendId).single();
  if (f?.calendar_id) return f.calendar_id;
  if (!hasGoogleCreds()) return null;

  const cal = client();
  const created = await cal.calendars.insert({
    requestBody: {
      summary: `⚽ WC26 — ${displayName}`,
      description: "World Cup 2026 — your picked matches. Lineups before kickoff, live scores in titles.",
      timeZone: "UTC",
    },
  });
  const calendarId = created.data.id!;

  // Public read (subscribe via cid link; security-by-obscurity of the id, per plan).
  await cal.acl.insert({ calendarId, requestBody: { role: "reader", scope: { type: "default" } } });

  // 48h welcome event so the add-calendar moment isn't blank (Design F8).
  const today = new Date();
  const dayStr = today.toISOString().slice(0, 10);
  const tomorrow = new Date(today.getTime() + 2 * 86400_000).toISOString().slice(0, 10);
  await cal.events.insert({
    calendarId,
    requestBody: {
      summary: "⚽ You're in! How this calendar works",
      description:
        "Your picked matches appear here automatically. Lineups land in each event ~1h before kickoff; the live score shows in the event title; results after. Change picks anytime with your personal link. This note deletes itself in 2 days.",
      start: { date: dayStr },
      end: { date: tomorrow },
      extendedProperties: { private: { matchId: "welcome" } },
    },
  });

  await sb.from("friends").update({ calendar_id: calendarId }).eq("id", friendId);
  return calendarId;
}
