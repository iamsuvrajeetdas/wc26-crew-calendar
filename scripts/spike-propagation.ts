// HOUR-1 SPIKE — the existential test. Run BEFORE building anything else.
// Protocol (CEO 2.1, redesigned): measure LOCKED-PHONE propagation, not
// attended-phone best case.
//
// Setup (manual, ~15 min):
//   1. Create a dedicated Google account for the app (NOT your personal one).
//   2. Google Cloud console: new project -> enable Calendar API -> OAuth client
//      (Desktop) -> set the OAuth consent screen to "In production" (unverified
//      is fine — ONLY the app account consents). Testing mode = 7-day token death.
//   3. Run `bun scripts/oauth-bootstrap.ts` once; paste the refresh token into .env.
//   4. On a SECOND Google account (yours), on a real phone: open the calendar's
//      ?cid= link and subscribe. Then BACKGROUND the calendar app >=30 min and
//      LOCK the phone.
//
// Run: bun scripts/spike-propagation.ts
//   - Creates a test event, then patches its title every 2 minutes with a
//     timestamp payload: "SPIKE n=3 sent=01:23:45Z".
//   - You note (on the locked phone, via lockscreen/widget/glances at the app
//     WITHOUT pulling to refresh) when each n appears. Record per platform:
//     iOS native Calendar AND Google Calendar app AND Android if available.
//   - Compute p50/p95 per platform. Judge kill criteria on LOCKED numbers:
//       < 5 min   -> build everything (live titles + alerts ON)
//       15-60 min -> CUT live titles + goal alerts; keep lineups/post-match
//       worse     -> ship picker over ICS; the differentiator is dead
//   - Also test (b): create an event starting in 2 min; does a subscriber with
//     "at time of event" default notification get a lockscreen push at all?
//     (Decision #42 made this a P1 gate for the alert feature.)
//   - Also test (c): delete a fired micro-event; any notification residue?
//   - Record everything in README.md "Spike results" — budgets get set from it.

import { calendar as gcal, auth as gauth } from "@googleapis/calendar";

const REFRESH_TOKEN = process.env.GOOGLE_REFRESH_TOKEN;
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const CAL_ID = process.env.SPIKE_CALENDAR_ID; // create one calendar manually or via precreate script

async function main() {
  if (!REFRESH_TOKEN || !CLIENT_ID || !CLIENT_SECRET || !CAL_ID) {
    console.error("Set GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN and SPIKE_CALENDAR_ID in env. See header comment.");
    process.exit(1);
  }
  const oauth2 = new gauth.OAuth2(CLIENT_ID, CLIENT_SECRET);
  oauth2.setCredentials({ refresh_token: REFRESH_TOKEN });
  const cal = gcal({ version: "v3", auth: oauth2 });

  const start = new Date(Date.now() + 60 * 60_000);
  const end = new Date(start.getTime() + 105 * 60_000);
  const created = await cal.events.insert({
    calendarId: CAL_ID,
    requestBody: {
      summary: "SPIKE n=0",
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      extendedProperties: { private: { matchId: "spike" } },
    },
  });
  const eventId = created.data.id!;
  console.log(`Created ${eventId}. Patching title every 2 min for 30 min. Watch the locked phone.`);

  for (let n = 1; n <= 15; n++) {
    await new Promise((r) => setTimeout(r, 2 * 60_000));
    const sent = new Date().toISOString().slice(11, 19);
    await cal.events.patch({
      calendarId: CAL_ID,
      eventId,
      requestBody: { summary: `SPIKE n=${n} sent=${sent}Z` },
    });
    console.log(`n=${n} sent at ${sent}Z — note arrival time per device`);
  }
  console.log("Done. Compute p50/p95 per platform; record in README; judge kill criteria on LOCKED numbers.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
