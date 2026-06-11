// One-time crosswalk builder (Eng A1): fd.org match id <-> ESPN event id for
// all 104 matches, plus ESPN-only enrichments fd.org's free tier lacks:
// knockout slot labels ("2A", "1B"...), venue, city.
//
// Strategy: ESPN scoreboard is date-scoped -> fetch per matchday. Group-stage
// matches match by (kickoff ±30min + team pair); knockout placeholders match
// by unique kickoff time within the date (teams are TBD on both sides) and
// ambiguities are reported for manual resolution.
//
// Run: FD_API_KEY=... bun scripts/build-crosswalk.ts
// Output: fixtures/crosswalk.json — verified by the CI completeness test.

import { writeFileSync, mkdirSync } from "node:fs";
import { FdMatchesResponseZ, FD_BASE, FD_WC_COMPETITION } from "../lib/adapters/fdorg";
import { normalizeTeam } from "../lib/adapters/teams";

interface Row {
  fdMatchId: string;
  espnEventId: string;
  kickoffUtc: string;
  stage: string;
  how: "teams" | "time-unique";
  homeSlot?: string; // ESPN abbreviation for placeholders, e.g. "2A", "W74"
  awaySlot?: string;
  venue?: string;
  city?: string;
}

async function main() {
  const fdKey = process.env.FD_API_KEY;
  if (!fdKey) {
    console.error("Set FD_API_KEY");
    process.exit(1);
  }
  mkdirSync("fixtures", { recursive: true });

  const fdRes = await fetch(`${FD_BASE}/competitions/${FD_WC_COMPETITION}/matches`, {
    headers: { "X-Auth-Token": fdKey },
  });
  const fd = FdMatchesResponseZ.parse(await fdRes.json()).matches;
  console.log(`fd.org: ${fd.length} matches`);

  // Unique tournament dates (UTC) from fd fixtures.
  const dates = [...new Set(fd.map((m) => m.utcDate.slice(0, 10)))].sort();
  console.log(`${dates.length} matchdays: ${dates[0]} .. ${dates[dates.length - 1]}`);

  type EspnLite = {
    eventId: string;
    date: string;
    homeName: string;
    awayName: string;
    homeAbbr: string;
    awayAbbr: string;
    venue?: string;
    city?: string;
  };
  const espn: EspnLite[] = [];
  for (const d of dates) {
    const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.world/scoreboard?dates=${d.replaceAll("-", "")}`;
    const res = await fetch(url);
    if (!res.ok) {
      console.error(`ESPN ${d}: HTTP ${res.status}`);
      continue;
    }
    const json: any = await res.json();
    for (const e of json.events ?? []) {
      const comp = e.competitions?.[0];
      const home = comp?.competitors?.find((c: any) => c.homeAway === "home");
      const away = comp?.competitors?.find((c: any) => c.homeAway === "away");
      espn.push({
        eventId: String(e.id),
        date: e.date,
        homeName: home?.team?.displayName ?? "",
        awayName: away?.team?.displayName ?? "",
        homeAbbr: home?.team?.abbreviation ?? "",
        awayAbbr: away?.team?.abbreviation ?? "",
        venue: comp?.venue?.fullName,
        city: comp?.venue?.address?.city,
      });
    }
    await new Promise((r) => setTimeout(r, 250)); // be polite
  }
  console.log(`ESPN: ${espn.length} events`);

  const rows: Row[] = [];
  const usedEspn = new Set<string>();
  const ambiguous: string[] = [];

  for (const m of fd) {
    const t = Date.parse(m.utcDate);
    const near = espn.filter(
      (e) => !usedEspn.has(e.eventId) && Math.abs(Date.parse(e.date) - t) <= 30 * 60_000,
    );
    let hit: EspnLite | undefined;
    let how: Row["how"] = "teams";

    if (m.homeTeam.name && m.awayTeam.name) {
      const pair = [normalizeTeam(m.homeTeam.name), normalizeTeam(m.awayTeam.name)].sort().join("|");
      hit = near.find(
        (e) => [normalizeTeam(e.homeName), normalizeTeam(e.awayName)].sort().join("|") === pair,
      );
    }
    if (!hit) {
      // Knockout placeholder (or alias gap): match by unique kickoff time.
      if (near.length === 1) {
        hit = near[0];
        how = "time-unique";
      } else if (near.length > 1) {
        ambiguous.push(`${m.id} @ ${m.utcDate}: ${near.length} ESPN candidates [${near.map((e) => e.eventId).join(",")}]`);
        continue;
      }
    }
    if (!hit) continue;
    usedEspn.add(hit.eventId);
    rows.push({
      fdMatchId: String(m.id),
      espnEventId: hit.eventId,
      kickoffUtc: m.utcDate,
      stage: m.stage,
      how,
      homeSlot: hit.homeAbbr || undefined,
      awaySlot: hit.awayAbbr || undefined,
      venue: hit.venue,
      city: hit.city,
    });
  }

  const matchedFd = new Set(rows.map((r) => r.fdMatchId));
  const unmatchedFd = fd.filter((m) => !matchedFd.has(String(m.id)));

  writeFileSync("fixtures/crosswalk.json", JSON.stringify(rows, null, 2));
  console.log(`\ncrosswalk: ${rows.length}/104 matched (${rows.filter((r) => r.how === "teams").length} by teams, ${rows.filter((r) => r.how === "time-unique").length} by unique time)`);
  if (ambiguous.length) console.log(`AMBIGUOUS (resolve manually):\n  ${ambiguous.join("\n  ")}`);
  if (unmatchedFd.length)
    console.log(`UNMATCHED fd: ${unmatchedFd.map((m) => `${m.id} ${m.utcDate} ${m.homeTeam.name ?? "TBD"}-${m.awayTeam.name ?? "TBD"}`).join("; ")}`);
  if (!ambiguous.length && !unmatchedFd.length) console.log("COMPLETE — 104/104, zero manual fixes needed.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
