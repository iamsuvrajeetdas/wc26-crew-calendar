import { describe, it, expect } from "vitest";
import { WC26_SERIES, F1_SERIES, isWc26, onlySeries } from "./series";
import { rowToMatch } from "./db";

describe("series spine", () => {
  it("isWc26 treats absent/null tag as WC26 (back-compat)", () => {
    expect(isWc26("wc26")).toBe(true);
    expect(isWc26(undefined)).toBe(true);
    expect(isWc26(null)).toBe(true);
    expect(isWc26("f1")).toBe(false);
  });

  it("rowToMatch maps series + label, defaulting legacy rows to wc26", () => {
    const soccer = rowToMatch({ id: "m1", state: "scheduled", kickoff_utc: "2026-06-28T13:00:00Z", stage: "R16" });
    expect(soccer.series).toBe("wc26"); // legacy row, column null → wc26
    expect(soccer.label).toBe(null);
    const f1 = rowToMatch({ id: "f1-r8-race", state: "scheduled", kickoff_utc: "2026-06-28T13:00:00Z", stage: "RACE", series: "f1", label: "Austrian GP — Race" });
    expect(f1.series).toBe("f1");
    expect(f1.label).toBe("Austrian GP — Race");
  });

  // THE C1 LEAK GUARD (the launch-day repaint-storm/crash catcher).
  // A WC26-only friend's desired set must contain ZERO F1 rows even when an F1
  // session is a non-GROUP "knockout-shaped" row that the inline OR would select.
  it("negative leak: onlySeries(wc26) drops every F1 row from a mixed desired set", () => {
    const mixedDesired = [
      { id: "wc26-r16-1", stage: "R16", series: "wc26" }, // knockout → auto-added to all WC26 friends
      { id: "wc26-grp-pick", stage: "GROUP", series: "wc26" }, // a group pick
      { id: "f1-r8-race", stage: "RACE", series: "f1" }, // F1 race — non-GROUP, WOULD match stage.neq.GROUP
      { id: "f1-r8-quali", stage: "QUALIFYING", series: "f1" },
      { id: "legacy-no-tag", stage: "QF" }, // pre-migration row, no series → wc26
    ];
    const wc26Set = onlySeries(mixedDesired, WC26_SERIES);
    expect(wc26Set.map((r) => r.id).sort()).toEqual(["legacy-no-tag", "wc26-grp-pick", "wc26-r16-1"]);
    expect(wc26Set.some((r) => r.id.startsWith("f1-"))).toBe(false); // no F1 leak
  });

  it("F1 desired set is the mirror image — only F1 rows", () => {
    const mixed = [
      { id: "wc26-r16-1", series: "wc26" },
      { id: "f1-r8-race", series: F1_SERIES },
      { id: "f1-r8-fp1", series: F1_SERIES },
    ];
    expect(onlySeries(mixed, F1_SERIES).map((r) => r.id)).toEqual(["f1-r8-race", "f1-r8-fp1"]);
  });
});
