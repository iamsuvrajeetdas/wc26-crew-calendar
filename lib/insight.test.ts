import { describe, expect, it } from "vitest";
import { computeInsights } from "./insight";
import type { Match } from "./types";

const mk = (h: string, a: string, hs: number, as: number, scorers: string[]): Match => ({
  id: `${h}${a}`, espnEventId: null, state: "final", kickoffUtc: "2026-06-12T00:00:00Z",
  stage: "GROUP", group: "Group A",
  home: { code: h, name: h + "land", placeholder: false },
  away: { code: a, name: a + "land", placeholder: false },
  score: { home: hs, away: as }, clock: null, lineups: null, scorers,
  venue: null, city: null, venueTzLabel: null, fetchedAtUtc: "2026-06-12T02:00:00Z",
});

describe("computeInsights", () => {
  it("empty before any finals", () => {
    expect(computeInsights([])).toEqual([]);
  });
  it("finds golden boot leader (OG excluded) and biggest win", () => {
    const finals = [
      mk("USA", "PAR", 4, 1, ["Balogun 31'", "Balogun 45'+5'", "Reyna 90'", "Bobadilla 7' (OG)"]),
      mk("KOR", "CZE", 2, 1, ["Hwang 67'", "Oh 80'", "Krejci 59'"]),
    ];
    const out = computeInsights(finals);
    expect(out[0]).toContain("Balogun leads with 2");
    expect(out.join(" ")).toContain("Biggest hammering: USAland 4-1 PARland");
    expect(out.join(" ")).not.toContain("Bobadilla"); // OG not counted as a scorer leader
  });
  it("falls back to goal-count when no standout", () => {
    const out = computeInsights([mk("A", "B", 1, 0, ["X 10'"])]);
    expect(out[0]).toContain("goals in 1 matches");
  });
});
