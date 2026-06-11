import { describe, expect, it } from "vitest";
import { buildCrosswalk, normalizeTeam } from "./teams";
import { assertEventMatches, parseClock } from "./espn";
import { fdStatusToState } from "./fdorg";

describe("team normalization (Eng A1 — the multi-source identity trap)", () => {
  it("maps the classic divergent spellings to one code", () => {
    expect(normalizeTeam("Korea Republic")).toBe("KOR");
    expect(normalizeTeam("South Korea")).toBe("KOR");
    expect(normalizeTeam("IR Iran")).toBe("IRN");
    expect(normalizeTeam("USA")).toBe("USA");
    expect(normalizeTeam("United States")).toBe("USA");
    expect(normalizeTeam("Türkiye")).toBe("TUR");
    expect(normalizeTeam("Turkey")).toBe("TUR");
  });
});

describe("crosswalk builder", () => {
  it("matches by time + normalized pair across naming differences", () => {
    const { matched, unmatchedFd, unmatchedEspn } = buildCrosswalk(
      [
        { id: "fd1", kickoffUtc: "2026-06-15T02:00:00Z", homeName: "Korea Republic", awayName: "United States" },
        { id: "fd2", kickoffUtc: "2026-06-15T18:00:00Z", homeName: "Argentina", awayName: "France" },
      ],
      [
        { eventId: "e9", kickoffUtc: "2026-06-15T02:00:00Z", homeName: "South Korea", awayName: "USA" },
        { eventId: "e8", kickoffUtc: "2026-06-15T18:05:00Z", homeName: "Argentina", awayName: "France" },
      ],
    );
    expect(matched).toHaveLength(2);
    expect(matched.find((m) => m.fdMatchId === "fd1")?.espnEventId).toBe("e9");
    expect(unmatchedFd).toHaveLength(0);
    expect(unmatchedEspn).toHaveLength(0);
  });
  it("reports unmatched on both sides instead of guessing", () => {
    const { matched, unmatchedFd, unmatchedEspn } = buildCrosswalk(
      [{ id: "fd1", kickoffUtc: "2026-06-15T02:00:00Z", homeName: "Brazil", awayName: "Ghana" }],
      [{ eventId: "e1", kickoffUtc: "2026-06-16T02:00:00Z", homeName: "Brazil", awayName: "Ghana" }], // wrong day
    );
    expect(matched).toHaveLength(0);
    expect(unmatchedFd).toEqual(["fd1"]);
    expect(unmatchedEspn).toEqual(["e1"]);
  });
});

describe("ESPN clock parsing (Eng H1 — full vocabulary or LIVE fallback)", () => {
  it("regular minute", () => {
    expect(parseClock("78'", 2)).toEqual({ kind: "minute", minute: 78 });
  });
  it("first-half stoppage 45'+3", () => {
    expect(parseClock("45' +3", 1)).toEqual({ kind: "minute", minute: 45, stoppage: 3 });
  });
  it("halftime via status name", () => {
    expect(parseClock("45'", 1, "STATUS_HALFTIME")).toEqual({ kind: "ht" });
  });
  it("extra time by period or minute", () => {
    expect(parseClock("104'", 3)).toEqual({ kind: "et_minute", minute: 104 });
    expect(parseClock("96'", 2)).toEqual({ kind: "et_minute", minute: 96 });
  });
  it("penalties via status name", () => {
    expect(parseClock("120'", 5, "STATUS_SHOOTOUT")).toEqual({ kind: "pens" });
  });
  it("anything unparseable falls back, never throws", () => {
    expect(parseClock("Halftime", 2)).toEqual({ kind: "unparseable" });
    expect(parseClock(undefined, undefined)).toEqual({ kind: "unparseable" });
  });
});

describe("guards", () => {
  it("id-mismatch guard (hostile QA: ESPN returns a different match)", () => {
    expect(assertEventMatches("e1", "e1")).toBe(true);
    expect(assertEventMatches("e1", "e2")).toBe(false);
  });
  it("unknown fd.org status returns null (schema-drift signal), never throws", () => {
    expect(fdStatusToState("FINISHED")).toBe("final");
    expect(fdStatusToState("SUSPENDED")).toBe("abandoned");
    expect(fdStatusToState("SOMETHING_NEW")).toBeNull();
  });
});
