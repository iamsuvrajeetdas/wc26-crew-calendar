// HOUR-1.5 DATA SPIKE — verify both free data sources against the LIVE
// tournament before writing the sync engine. No keys needed for ESPN;
// football-data.org free key: https://www.football-data.org/client/register
//
// Run: FD_API_KEY=... bun scripts/spike-data.ts
//
// What it verifies (and what to record in README):
//   1. fd.org WC2026 fixtures: competition code, bracket slot naming for
//      knockout placeholders, venue field presence, status vocabulary.
//   2. ESPN scoreboard (slug fifa.world — adjust if 404): live score fields,
//      displayClock formats (capture the FULL vocabulary: HT, 45'+3, ET, pens),
//      lineups/rosters presence in summary, scoring plays for scorer names.
//   3. Crosswalk dry run: how many of today's matches auto-match
//      (buildCrosswalk) — target is ALL; record any aliases to add to teams.ts.
//   4. Save raw responses into fixtures/ — they become recorded-replay test tapes.

import { writeFileSync, mkdirSync } from "node:fs";
import { EspnScoreboardZ, ESPN_SCOREBOARD } from "../lib/adapters/espn";
import { FdMatchesResponseZ, FD_BASE, FD_WC_COMPETITION } from "../lib/adapters/fdorg";
import { buildCrosswalk } from "../lib/adapters/teams";

async function main() {
  mkdirSync("fixtures", { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);

  // 1. football-data.org
  const fdKey = process.env.FD_API_KEY;
  let fdMatches: { id: string; kickoffUtc: string; homeName: string; awayName: string }[] = [];
  if (!fdKey) {
    console.log("FD_API_KEY not set — skipping fd.org (register free at football-data.org)");
  } else {
    const res = await fetch(`${FD_BASE}/competitions/${FD_WC_COMPETITION}/matches`, {
      headers: { "X-Auth-Token": fdKey },
    });
    console.log(`fd.org status: ${res.status}`);
    const json = await res.json();
    writeFileSync(`fixtures/fdorg-${stamp}.json`, JSON.stringify(json, null, 2));
    const parsed = FdMatchesResponseZ.safeParse(json);
    console.log(`fd.org zod: ${parsed.success ? "OK" : "SCHEMA DRIFT — fix FdMatchZ"}`);
    if (parsed.success) {
      console.log(`fd.org matches: ${parsed.data.matches.length} (expect 104)`);
      const placeholder = parsed.data.matches.find((m) => !m.homeTeam.name);
      console.log(`knockout placeholder sample:`, JSON.stringify(placeholder?.homeTeam ?? "none yet"));
      fdMatches = parsed.data.matches.map((m) => ({
        id: String(m.id),
        kickoffUtc: m.utcDate,
        homeName: m.homeTeam.name ?? "TBD",
        awayName: m.awayTeam.name ?? "TBD",
      }));
    }
  }

  // 2. ESPN
  const res2 = await fetch(ESPN_SCOREBOARD());
  console.log(`ESPN scoreboard status: ${res2.status} (404 => try other slugs: fifa.wwc? check sportsdataverse-js)`);
  if (res2.ok) {
    const json2 = await res2.json();
    writeFileSync(`fixtures/espn-scoreboard-${stamp}.json`, JSON.stringify(json2, null, 2));
    const parsed2 = EspnScoreboardZ.safeParse(json2);
    console.log(`ESPN zod: ${parsed2.success ? "OK" : "SCHEMA DRIFT — fix EspnEventZ (expected pre-spike)"}`);
    if (parsed2.success) {
      for (const e of parsed2.data.events) {
        console.log(
          `  event ${e.id}: clock="${e.status.displayClock}" period=${e.status.period} state=${e.status.type.state} name=${e.status.type.name}`,
        );
      }
      // 3. crosswalk dry run
      if (fdMatches.length) {
        const espnInput = parsed2.data.events.map((e) => ({
          eventId: e.id,
          kickoffUtc: e.date,
          homeName: e.competitions[0].competitors.find((c) => c.homeAway === "home")?.team.displayName ?? "",
          awayName: e.competitions[0].competitors.find((c) => c.homeAway === "away")?.team.displayName ?? "",
        }));
        const xw = buildCrosswalk(fdMatches, espnInput);
        console.log(
          `crosswalk: ${xw.matched.length} matched, unmatched fd=${xw.unmatchedFd.length} espn=${xw.unmatchedEspn.length}`,
        );
        if (xw.unmatchedEspn.length) console.log("ADD ALIASES to lib/adapters/teams.ts for:", xw.unmatchedEspn);
      }
    }
  }
  console.log("\nRaw tapes saved to fixtures/. Record findings in README §Spike results.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
