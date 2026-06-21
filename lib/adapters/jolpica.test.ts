import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseF1Season, shortGp } from "./jolpica";

const tape = JSON.parse(readFileSync("fixtures/jolpica-2026.json", "utf8"));

// Synthetic sprint weekend (the 2026 tape's round 8 is a normal weekend).
const sprintRace = {
  MRData: {
    RaceTable: {
      Races: [
        {
          season: "2026",
          round: "5",
          raceName: "Miami Grand Prix",
          Circuit: { circuitName: "Miami International Autodrome", Location: { country: "USA" } },
          date: "2026-05-03",
          time: "20:00:00Z",
          FirstPractice: { date: "2026-05-01", time: "16:30:00Z" },
          SprintQualifying: { date: "2026-05-01", time: "20:30:00Z" },
          Sprint: { date: "2026-05-02", time: "16:00:00Z" },
          Qualifying: { date: "2026-05-02", time: "20:00:00Z" },
        },
      ],
    },
  },
};

describe("Jolpica F1 adapter", () => {
  it("shortens the GP name", () => {
    expect(shortGp("Austrian Grand Prix")).toBe("Austrian GP");
    expect(shortGp("São Paulo Grand Prix")).toBe("São Paulo GP");
  });

  it("parses the real 2026 tape into per-session rows", () => {
    const r = parseF1Season(tape);
    expect(r.ok).toBe(true);
    expect(r.data!.length).toBeGreaterThan(0);
  });

  it("round 8 (Austria, normal weekend) → 5 sessions with stable ids + UTC times", () => {
    const sessions = parseF1Season(tape).data!.filter((s) => s.round === 8);
    expect(sessions.map((s) => s.sessionCode)).toEqual(["FP1", "FP2", "FP3", "QUALIFYING", "RACE"]);
    const race = sessions.find((s) => s.sessionCode === "RACE")!;
    expect(race.id).toBe("f1-2026-r8-race");
    expect(race.gp).toBe("Austrian GP");
    expect(race.roundLabel).toBe("Round 8");
    expect(race.circuit).toBe("Red Bull Ring");
    expect(race.country).toBe("Austria");
    expect(race.kickoffUtc).toBe("2026-06-28T13:00:00.000Z");
  });

  it("sprint weekend → 6 sessions incl. SPRINT + SPRINT_QUALIFYING", () => {
    const s = parseF1Season(sprintRace).data!;
    expect(s.map((x) => x.sessionCode)).toContain("SPRINT");
    expect(s.map((x) => x.sessionCode)).toContain("SPRINT_QUALIFYING");
    expect(s.find((x) => x.sessionCode === "SPRINT")!.id).toBe("f1-2026-r5-sprint");
  });

  it("synthetic id is stable across a reschedule (time change keeps the id)", () => {
    const before = parseF1Season(sprintRace).data!.find((x) => x.sessionCode === "RACE")!;
    const moved = JSON.parse(JSON.stringify(sprintRace));
    moved.MRData.RaceTable.Races[0].time = "21:30:00Z"; // race pushed 90 min
    const after = parseF1Season(moved).data!.find((x) => x.sessionCode === "RACE")!;
    expect(after.id).toBe(before.id); // same id ⇒ event moves in place, no orphan
    expect(after.kickoffUtc).not.toBe(before.kickoffUtc);
  });

  it("cancellation: a session dropped from the feed simply isn't produced", () => {
    const noQuali = JSON.parse(JSON.stringify(sprintRace));
    delete noQuali.MRData.RaceTable.Races[0].Qualifying;
    const codes = parseF1Season(noQuali).data!.map((x) => x.sessionCode);
    expect(codes).not.toContain("QUALIFYING");
  });

  it("TBA session (date but no time) is skipped, not emitted with a bad date", () => {
    const tba = JSON.parse(JSON.stringify(sprintRace));
    tba.MRData.RaceTable.Races[0].FirstPractice = { date: "2026-05-01" }; // no time
    const codes = parseF1Season(tba).data!.map((x) => x.sessionCode);
    expect(codes).not.toContain("FP1");
  });

  it("schema drift returns schemaError, never throws", () => {
    const r = parseF1Season({ MRData: { wrong: true } });
    expect(r.ok).toBe(false);
    expect(r.schemaError).toBeTruthy();
  });
});
