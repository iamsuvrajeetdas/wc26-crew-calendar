import { describe, expect, it } from "vitest";
import { eventColorId, renderAlertTitle, renderDescription, renderHash, renderLineup, renderTitle, sanitize, slotLabel } from "./render";
import type { Match } from "./types";

const base: Match = {
  id: "1",
  espnEventId: "e1",
  state: "scheduled",
  kickoffUtc: "2026-06-14T01:00:00Z",
  stage: "GROUP",
  group: "Group C",
  home: { code: "ARG", name: "Argentina", placeholder: false },
  away: { code: "FRA", name: "France", placeholder: false },
  score: null,
  clock: null,
  lineups: null,
  scorers: null,
  venue: "Estadio Azteca",
  city: "Mexico City",
  venueTzLabel: "CT",
  fetchedAtUtc: "2026-06-13T00:00:00Z",
};

// FROZEN TEMPLATE SNAPSHOTS — a failing test here means a re-patch storm.
describe("renderTitle (frozen)", () => {
  it("scheduled group", () => {
    expect(renderTitle(base)).toBe("⚽ ARG vs FRA · Group C");
  });
  it("scheduled knockout placeholder", () => {
    expect(
      renderTitle({
        ...base,
        stage: "R32",
        group: null,
        home: { code: "1A", name: "Winner Group A", placeholder: true },
        away: { code: "2B", name: "Runner-up Group B", placeholder: true },
      }),
    ).toBe("⚽ Group A winner vs Group B 2nd · R32");
  });
  it("lineups out", () => {
    expect(renderTitle({ ...base, state: "lineups" })).toBe("⚽ ARG vs FRA · lineups out");
  });
  it("live with minute", () => {
    expect(
      renderTitle({ ...base, state: "live", score: { home: 2, away: 1 }, clock: { kind: "minute", minute: 78 } }),
    ).toBe("⚽ ARG 2-1 FRA · 78'");
  });
  it("live first-half stoppage", () => {
    expect(
      renderTitle({
        ...base,
        state: "live",
        score: { home: 0, away: 0 },
        clock: { kind: "minute", minute: 45, stoppage: 3 },
      }),
    ).toBe("⚽ ARG 0-0 FRA · 45'+3");
  });
  it("halftime", () => {
    expect(renderTitle({ ...base, state: "live", score: { home: 1, away: 0 }, clock: { kind: "ht" } })).toBe(
      "⚽ ARG 1-0 FRA · HT",
    );
  });
  it("extra time", () => {
    expect(
      renderTitle({
        ...base,
        state: "extra_time",
        score: { home: 2, away: 2 },
        clock: { kind: "et_minute", minute: 104 },
      }),
    ).toBe("⚽ ARG 2-2 FRA · ET 104'");
  });
  it("penalties", () => {
    expect(
      renderTitle({ ...base, state: "penalties", score: { home: 2, away: 2 }, clock: { kind: "pens" } }),
    ).toBe("⚽ ARG 2-2 FRA · PENS");
  });
  it("unparseable clock falls back to LIVE (Eng H1)", () => {
    expect(
      renderTitle({ ...base, state: "live", score: { home: 1, away: 1 }, clock: { kind: "unparseable" } }),
    ).toBe("⚽ ARG 1-1 FRA · LIVE");
  });
  it("final FT", () => {
    expect(renderTitle({ ...base, state: "final", score: { home: 3, away: 0 } })).toBe("⚽ ARG 3-0 FRA · FT");
  });
  it("final AET with pens", () => {
    expect(
      renderTitle({
        ...base,
        state: "final",
        score: { home: 2, away: 2, aet: true, pens: { home: 4, away: 3 } },
      }),
    ).toBe("⚽ ARG 2-2 FRA · FT (AET, p4-3)");
  });
  it("postponed and abandoned", () => {
    expect(renderTitle({ ...base, state: "postponed" })).toBe("⚽ ARG vs FRA · postponed");
    expect(renderTitle({ ...base, state: "abandoned" })).toBe("⚽ ARG vs FRA · abandoned");
  });
});

describe("renderAlertTitle (frozen — lockscreen copy)", () => {
  const ha = { homeCode: "ARG", awayCode: "FRA" };
  it("goal", () => {
    expect(
      renderAlertTitle({ kind: "goal", teamCode: "ARG", player: "Álvarez", scoreAfter: { home: 1, away: 0 }, ...ha }),
    ).toBe("⚽ ARG GOAL — Álvarez · ARG 1-0 FRA");
  });
  it("own goal", () => {
    expect(
      renderAlertTitle({ kind: "own_goal", teamCode: "FRA", player: "Saliba", scoreAfter: { home: 1, away: 0 }, ...ha }),
    ).toBe("⚽ OG — Saliba · ARG 1-0 FRA");
  });
  it("red card", () => {
    expect(renderAlertTitle({ kind: "red_card", teamCode: "FRA", player: "Upamecano", minute: 71, ...ha })).toBe(
      "🟥 FRA — Upamecano 71'",
    );
  });
  it("lineups", () => {
    expect(renderAlertTitle({ kind: "lineups", teamCode: "ARG", player: "Messi starts", ...ha })).toBe(
      "📋 ARG lineups: Messi starts",
    );
  });
  it("penalties starting", () => {
    expect(renderAlertTitle({ kind: "pens_start", teamCode: "", ...ha })).toBe("⚽ ARG–FRA: penalties");
  });
});

describe("renderLineup (vertical, proportional-font-safe — Design F13)", () => {
  it("renders one line per row, never 2D art", () => {
    const out = renderLineup({
      teamCode: "ARG",
      formation: "4-3-3",
      rows: [
        { pos: "GK", players: ["Martínez"] },
        { pos: "DF", players: ["Molina", "Romero", "Otamendi", "Tagliafico"] },
        { pos: "MF", players: ["De Paul", "Fernández", "Mac Allister"] },
        { pos: "FW", players: ["Messi", "Álvarez", "Di María"] },
      ],
    });
    expect(out).toBe(
      "ARG · 4-3-3\nGK Martínez\nDF Molina · Romero · Otamendi · Tagliafico\nMF De Paul · Fernández · Mac Allister\nFW Messi · Álvarez · Di María",
    );
  });
});

describe("renderDescription (frozen section order)", () => {
  it("final includes score, scorers, highlights link, footer", () => {
    const out = renderDescription({
      match: { ...base, state: "final", score: { home: 2, away: 0 }, scorers: ["Álvarez 23'", "Messi 67'"] },
      statusLine: "Full time",
      updatedAtVenueLocal: "19:42 CT",
    });
    expect(out).toContain("🏁 FULL TIME: ARG 2-0 FRA");
    expect(out).toContain("🥅 Goals: Álvarez 23', Messi 67'");
    expect(out).toContain("youtube.com/results");
    expect(out.endsWith("🕐 Updated as of 19:42 CT")).toBe(true);
    expect(out).toContain("📍 Estadio Azteca · Mexico City");
  });
  it("live footer uses match clock, not wall time (Design F18)", () => {
    const out = renderDescription({
      match: { ...base, state: "live", score: { home: 1, away: 0 }, clock: { kind: "minute", minute: 78 } },
      statusLine: "LIVE",
      updatedAtVenueLocal: "19:42 CT",
    });
    expect(out.endsWith("🕐 Updated as of 78'")).toBe(true);
  });
});

describe("sanitize (Eng S2)", () => {
  it("strips HTML from adapter strings", () => {
    expect(sanitize("<img src=x onerror=alert(1)>Álvarez")).toBe("Álvarez");
    expect(sanitize("A<b>B</b>C")).toBe("ABC");
  });
});

describe("renderHash", () => {
  it("stable and content-sensitive", () => {
    const a = renderHash("t", "d");
    expect(renderHash("t", "d")).toBe(a);
    expect(renderHash("t", "d2")).not.toBe(a);
  });
});

describe("eventColorId (template v2 palette)", () => {
  it("live states are Tomato, lineups Banana, final Graphite", () => {
    expect(eventColorId({ ...base, state: "live" })).toBe("11");
    expect(eventColorId({ ...base, state: "extra_time" })).toBe("11");
    expect(eventColorId({ ...base, state: "penalties" })).toBe("11");
    expect(eventColorId({ ...base, state: "lineups" })).toBe("5");
    expect(eventColorId({ ...base, state: "final" })).toBe("8");
    expect(eventColorId({ ...base, state: "postponed" })).toBe("6");
  });
  it("scheduled: group Basil, knockout Blueberry, THE FINAL Flamingo", () => {
    expect(eventColorId(base)).toBe("10");
    expect(eventColorId({ ...base, stage: "R32", group: null })).toBe("9");
    expect(eventColorId({ ...base, stage: "FINAL", group: null })).toBe("4");
  });
  it("color participates in the hash (color change = patch)", () => {
    expect(renderHash("t", "d", "10")).not.toBe(renderHash("t", "d", "11"));
  });
});

describe("slotLabel (knockout decoding, real 2026 vocabulary)", () => {
  it("decodes every observed code", () => {
    expect(slotLabel("1A")).toBe("Group A winner");
    expect(slotLabel("2B")).toBe("Group B 2nd");
    expect(slotLabel("3RD")).toBe("best 3rd");
    expect(slotLabel("RD32")).toBe("R32 winner");
    expect(slotLabel("RD16 W1")).toBe("R16 winner");
    expect(slotLabel("QFW1")).toBe("QF winner");
    expect(slotLabel("QW4")).toBe("QF winner"); // ESPN typo in the wild
    expect(slotLabel("SF L1")).toBe("SF loser");
    expect(slotLabel("SFW2")).toBe("SF winner");
    expect(slotLabel("BRA")).toBe("BRA"); // real teams pass through
  });
  it("long labels for descriptions", () => {
    expect(slotLabel("1L", true)).toBe("the winner of Group L");
    expect(slotLabel("3RD", true)).toBe("one of the best third-placed teams");
  });
  it("THE FINAL gets the trophy title", () => {
    const final = {
      ...base, stage: "FINAL", group: null,
      home: { code: "SFW1", name: "SFW1", placeholder: true },
      away: { code: "SFW2", name: "SFW2", placeholder: true },
    };
    expect(renderTitle(final)).toBe("🏆 World Cup FINAL · SF winner vs SF winner");
  });
  it("placeholder description explains who plays", () => {
    const out = renderDescription({
      match: { ...base, stage: "R32", group: null, home: { code: "1E", name: "1E", placeholder: true }, away: { code: "3RD", name: "3RD", placeholder: true } },
      statusLine: "🔮 Teams decided when the bracket resolves",
    });
    expect(out).toContain("🔮 Who plays here: the winner of Group E vs one of the best third-placed teams");
  });
});
