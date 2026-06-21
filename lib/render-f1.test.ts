import { describe, it, expect } from "vitest";
import type { Match } from "./types";
import { renderF1Title, renderF1Description, f1SessionLabel, f1Reminders, f1ColorId } from "./render-f1";

// Minimal F1-shaped Match (soccer fields unused on the F1 lane).
function f1Match(over: Partial<Match>): Match {
  return {
    id: "f1-2026-r8-race",
    espnEventId: null,
    state: "scheduled",
    kickoffUtc: "2026-06-28T13:00:00Z",
    stage: "RACE",
    group: "Round 8",
    home: { code: "", name: "", placeholder: false },
    away: { code: "", name: "", placeholder: false },
    score: null,
    clock: null,
    lineups: null,
    scorers: null,
    venue: "Red Bull Ring",
    city: "Austria",
    venueTzLabel: null,
    fetchedAtUtc: "2026-06-21T00:00:00Z",
    series: "f1",
    label: "Austrian GP",
    ...over,
  };
}

describe("F1 render lane (forked from the frozen soccer renderer)", () => {
  it("title is the approved short format", () => {
    expect(renderF1Title(f1Match({ stage: "RACE" }))).toBe("🏎️ Austrian GP — Race");
    expect(renderF1Title(f1Match({ stage: "QUALIFYING" }))).toBe("🏎️ Austrian GP — Qualifying");
    expect(renderF1Title(f1Match({ stage: "SPRINT_QUALIFYING" }))).toBe("🏎️ Austrian GP — Sprint Qualifying");
    expect(renderF1Title(f1Match({ stage: "FP1" }))).toBe("🏎️ Austrian GP — FP1");
  });

  it("description is one line: round · circuit, country · series — no score", () => {
    expect(renderF1Description(f1Match({}))).toBe("Round 8 · Red Bull Ring, Austria · Formula 1 2026");
  });

  it("never emits a soccer score / 'vs' / minute clock", () => {
    const t = renderF1Title(f1Match({ stage: "RACE" }));
    expect(t).not.toMatch(/\bvs\b/);
    expect(t).not.toMatch(/\d+-\d+/); // no "2-1" score
    expect(t).not.toContain("⚽");
  });

  it("session labels map correctly", () => {
    expect(f1SessionLabel("FP3")).toBe("FP3");
    expect(f1SessionLabel("SPRINT")).toBe("Sprint");
    expect(f1SessionLabel("RACE")).toBe("Race");
  });

  it("reminders: competitive sessions get 1h + start, practice gets start only", () => {
    expect(f1Reminders("RACE")).toEqual([60, 0]);
    expect(f1Reminders("QUALIFYING")).toEqual([60, 0]);
    expect(f1Reminders("SPRINT")).toEqual([60, 0]);
    expect(f1Reminders("FP1")).toEqual([0]);
    expect(f1ColorId()).toBe("11");
  });
});
