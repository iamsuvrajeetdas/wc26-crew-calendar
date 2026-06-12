import { describe, expect, it } from "vitest";
import { computeStandings, scenarioForTeam } from "./scenarios";
import type { Match } from "./types";

const mk = (home: string, away: string, state: Match["state"], hg?: number, ag?: number, kickoff = "2026-06-24T19:00:00Z"): Match => ({
  id: `${home}-${away}`,
  espnEventId: null,
  state,
  kickoffUtc: kickoff,
  stage: "GROUP",
  group: "Group X",
  home: { code: home, name: home, placeholder: false },
  away: { code: away, name: away, placeholder: false },
  score: hg !== undefined ? { home: hg, away: ag! } : null,
  clock: null,
  lineups: null,
  scorers: null,
  venue: null,
  city: null,
  venueTzLabel: null,
  fetchedAtUtc: "2026-06-20T00:00:00Z",
});

// MD1: A 1-0 B, C 2-0 D · MD2: A 1-0 C, D 1-0 B · MD3 (upcoming): A vs D, B vs C
const group: Match[] = [
  mk("A", "B", "final", 1, 0),
  mk("C", "D", "final", 2, 0),
  mk("A", "C", "final", 1, 0),
  mk("D", "B", "final", 1, 0),
  mk("A", "D", "scheduled"),
  mk("B", "C", "scheduled"),
];

describe("computeStandings", () => {
  it("orders by pts, gd, gf", () => {
    const t = computeStandings(["A", "B", "C", "D"], [
      { home: "A", away: "B", hg: 1, ag: 0 },
      { home: "C", away: "D", hg: 2, ag: 0 },
      { home: "A", away: "C", hg: 1, ag: 0 },
      { home: "D", away: "B", hg: 1, ag: 0 },
    ]);
    expect(t.map((r) => r.code)).toEqual(["A", "C", "D", "B"]);
    expect(t[0].pts).toBe(6);
  });
});

describe("scenarioForTeam (within-group, parallel-match aware)", () => {
  it("null when the team hasn't played exactly 2", () => {
    expect(scenarioForTeam("A", group.slice(0, 2).concat(group.slice(4)))).toBeNull();
  });
  it("C: win secures, draw and loss depend on the parallel A–D result", () => {
    const s = scenarioForTeam("C", group)!;
    expect(s.title).toBe("🔮 C: route to the knockouts");
    const lines = s.body.split("\n");
    expect(lines.find((l) => l.startsWith("✅"))).toContain("secured");
    expect(lines.find((l) => l.startsWith("🤝"))).toContain("through if A beat D or A–D draw");
    expect(lines.find((l) => l.startsWith("❌"))).toContain("through if A beat D");
    expect(s.body).toContain("best-third-place paths aren't modeled");
  });
  it("A on 6 points: through whatever happens", () => {
    const s = scenarioForTeam("A", group)!;
    for (const e of ["✅", "🤝", "❌"]) {
      expect(s.body.split("\n").find((l) => l.startsWith(e))).toContain("secured");
    }
  });
});
