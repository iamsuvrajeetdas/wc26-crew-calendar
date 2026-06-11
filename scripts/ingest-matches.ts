// Seed/refresh the matches table from fd.org (authoritative) enriched by the
// crosswalk (espn_event_id, knockout slot labels, venue/city — fd free tier
// lacks all three). Idempotent upsert; safe to re-run. The sync route's
// fixture-refresh path reuses this mapping (lib equivalent lands with the
// engine wiring).
//
// Run: bun --env-file=.env.local scripts/ingest-matches.ts
//   (fetches fd.org live; falls back to the newest fixtures/fdorg-*.json tape)

import { readFileSync, readdirSync } from "node:fs";
import { Client } from "pg";
import { FdMatchesResponseZ, FD_BASE, FD_WC_COMPETITION, fdStatusToState, type FdMatch } from "../lib/adapters/fdorg";

const PROJECT_REF = "xytdqrdiekwpdngdsfxt";

const STAGE_MAP: Record<string, string> = {
  GROUP_STAGE: "GROUP",
  LAST_32: "R32",
  LAST_16: "R16",
  QUARTER_FINALS: "QF",
  SEMI_FINALS: "SF",
  THIRD_PLACE: "3RD",
  FINAL: "FINAL",
};

function groupLabel(g: string | null): string | null {
  if (!g) return null;
  return g.replace("GROUP_", "Group "); // "GROUP_A" -> "Group A"
}

interface XwRow {
  fdMatchId: string;
  espnEventId: string;
  homeSlot?: string;
  awaySlot?: string;
  venue?: string;
  city?: string;
}

async function loadFd(): Promise<FdMatch[]> {
  const key = process.env.FD_API_KEY;
  if (key) {
    const res = await fetch(`${FD_BASE}/competitions/${FD_WC_COMPETITION}/matches`, {
      headers: { "X-Auth-Token": key },
    });
    if (res.ok) {
      const parsed = FdMatchesResponseZ.safeParse(await res.json());
      if (parsed.success) return parsed.data.matches;
      console.warn("fd.org schema drift — falling back to tape");
    } else {
      console.warn(`fd.org HTTP ${res.status} — falling back to tape`);
    }
  }
  const tape = readdirSync("fixtures").filter((f) => f.startsWith("fdorg-")).sort().pop();
  if (!tape) throw new Error("no fd.org tape in fixtures/");
  return FdMatchesResponseZ.parse(JSON.parse(readFileSync(`fixtures/${tape}`, "utf8"))).matches;
}

async function main() {
  const password = process.env.SUPABASE_DB_PASSWORD!;
  const client = new Client({
    connectionString: `postgresql://postgres:${encodeURIComponent(password)}@db.${PROJECT_REF}.supabase.co:5432/postgres`,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  const fd = await loadFd();
  const xw: XwRow[] = JSON.parse(readFileSync("fixtures/crosswalk.json", "utf8"));
  const xwById = new Map(xw.map((r) => [r.fdMatchId, r]));
  const nowIso = new Date().toISOString();

  let upserted = 0;
  for (const m of fd) {
    const x = xwById.get(String(m.id));
    const state = fdStatusToState(m.status) ?? "scheduled";
    const homeCode = m.homeTeam.tla ?? x?.homeSlot ?? "TBD";
    const awayCode = m.awayTeam.tla ?? x?.awaySlot ?? "TBD";
    const score =
      m.status === "FINISHED" && m.score.fullTime.home !== null
        ? {
            home: m.score.fullTime.home,
            away: m.score.fullTime.away,
            ...(m.score.duration === "PENALTY_SHOOTOUT" && m.score.penalties
              ? { pens: { home: m.score.penalties.home, away: m.score.penalties.away }, aet: true }
              : m.score.duration === "EXTRA_TIME"
                ? { aet: true }
                : {}),
          }
        : null;

    await client.query(
      `insert into matches (id, espn_event_id, state, kickoff_utc, stage, group_name,
         home_code, home_name, home_placeholder, away_code, away_name, away_placeholder,
         score, venue, city, fetched_at_utc)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       on conflict (id) do update set
         espn_event_id = excluded.espn_event_id,
         state = excluded.state,
         kickoff_utc = excluded.kickoff_utc,
         home_code = excluded.home_code, home_name = excluded.home_name, home_placeholder = excluded.home_placeholder,
         away_code = excluded.away_code, away_name = excluded.away_name, away_placeholder = excluded.away_placeholder,
         score = excluded.score, venue = excluded.venue, city = excluded.city,
         fetched_at_utc = excluded.fetched_at_utc, updated_at = now()`,
      [
        String(m.id),
        x?.espnEventId ?? null,
        state,
        m.utcDate,
        STAGE_MAP[m.stage] ?? m.stage,
        groupLabel(m.group),
        homeCode,
        m.homeTeam.name ?? homeCode,
        m.homeTeam.name === null,
        awayCode,
        m.awayTeam.name ?? awayCode,
        m.awayTeam.name === null,
        score ? JSON.stringify(score) : null,
        x?.venue ?? null,
        x?.city ?? null,
        nowIso,
      ],
    );
    upserted++;
  }

  const counts = await client.query(
    `select state, count(*)::int as n from matches group by state order by n desc`,
  );
  const xwCount = await client.query(`select count(*)::int as n from matches where espn_event_id is not null`);
  console.log(`upserted ${upserted} matches`);
  console.log("by state:", counts.rows.map((r: { state: string; n: number }) => `${r.state}=${r.n}`).join(" "));
  console.log(`with espn_event_id: ${xwCount.rows[0].n}/104`);
  await client.end();
}

main().catch((e) => {
  console.error("INGEST FAILED:", e?.message ?? e);
  process.exit(1);
});
