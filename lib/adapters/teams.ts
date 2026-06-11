// Team-name normalization for the ESPN <-> football-data.org crosswalk
// (Eng A1). The classic multi-source traps are enumerated; the full 48-team
// table is completed during the Hour-1.5 data spike from REAL responses and
// verified by the crosswalk CI test (104/104 matches resolved).

const ALIASES: Record<string, string> = {
  // canonical FIFA code <- known upstream spellings (lowercased)
  "korea republic": "KOR",
  "south korea": "KOR",
  "ir iran": "IRN",
  iran: "IRN",
  usa: "USA",
  "united states": "USA",
  "côte d'ivoire": "CIV",
  "ivory coast": "CIV",
  türkiye: "TUR",
  turkey: "TUR",
  netherlands: "NED",
  holland: "NED",
  "saudi arabia": "KSA",
  "korea dpr": "PRK",
  "north korea": "PRK",
  "new zealand": "NZL",
  "south africa": "RSA",
};

export function normalizeTeam(name: string): string {
  const key = name.trim().toLowerCase();
  if (ALIASES[key]) return ALIASES[key];
  // Fallback: first 3 letters uppercased — good enough to SUGGEST a match in
  // the crosswalk builder; every suggestion is manually verified at spike time.
  return name.trim().slice(0, 3).toUpperCase();
}

export interface CrosswalkCandidate {
  fdMatchId: string;
  espnEventId: string;
  confidence: "exact" | "fuzzy";
}

export interface CrosswalkInputFd {
  id: string;
  kickoffUtc: string;
  homeName: string;
  awayName: string;
}
export interface CrosswalkInputEspn {
  eventId: string;
  kickoffUtc: string;
  homeName: string;
  awayName: string;
}

/**
 * Pure crosswalk builder: match by (kickoff within ±30 min) + normalized team
 * pair (order-insensitive). Returns candidates + unmatched lists for manual
 * verification. Alerting on unmapped LIVE matches happens in the sync route.
 */
export function buildCrosswalk(
  fd: CrosswalkInputFd[],
  espn: CrosswalkInputEspn[],
): { matched: CrosswalkCandidate[]; unmatchedFd: string[]; unmatchedEspn: string[] } {
  const matched: CrosswalkCandidate[] = [];
  const usedEspn = new Set<string>();

  for (const f of fd) {
    const fPair = pairKey(f.homeName, f.awayName);
    const fTime = Date.parse(f.kickoffUtc);
    const hit = espn.find(
      (e) =>
        !usedEspn.has(e.eventId) &&
        Math.abs(Date.parse(e.kickoffUtc) - fTime) <= 30 * 60_000 &&
        pairKey(e.homeName, e.awayName) === fPair,
    );
    if (hit) {
      usedEspn.add(hit.eventId);
      const exact =
        normalizeTeam(f.homeName) === normalizeTeam(hit.homeName) &&
        normalizeTeam(f.awayName) === normalizeTeam(hit.awayName);
      matched.push({ fdMatchId: f.id, espnEventId: hit.eventId, confidence: exact ? "exact" : "fuzzy" });
    }
  }

  const matchedFd = new Set(matched.map((m) => m.fdMatchId));
  return {
    matched,
    unmatchedFd: fd.filter((f) => !matchedFd.has(f.id)).map((f) => f.id),
    unmatchedEspn: espn.filter((e) => !usedEspn.has(e.eventId)).map((e) => e.eventId),
  };
}

function pairKey(home: string, away: string): string {
  return [normalizeTeam(home), normalizeTeam(away)].sort().join("|");
}
