import { describe, expect, it } from "vitest";
import { isIdle, isInLineupPollWindow, isInWindow } from "./window";

describe("kickoff-relative windows (Eng E3 — the 02:00 UTC boundary bug)", () => {
  const kickoff = "2026-06-15T02:00:00Z"; // US evening match, straddles UTC days

  it("in window at T-85 (previous UTC day, 00:35)", () => {
    expect(isInWindow(Date.parse("2026-06-15T00:35:00Z"), kickoff)).toBe(true);
  });
  it("in lineup poll window at T-70, not at T-80", () => {
    expect(isInLineupPollWindow(Date.parse("2026-06-15T00:50:00Z"), kickoff)).toBe(true);
    expect(isInLineupPollWindow(Date.parse("2026-06-15T00:40:00Z"), kickoff)).toBe(false);
  });
  it("out of window at T+200", () => {
    expect(isInWindow(Date.parse("2026-06-15T05:20:00Z"), kickoff)).toBe(false);
  });
  it("idle guard true only when no match in window (Eng E2 fast-exit)", () => {
    const ks = ["2026-06-15T02:00:00Z", "2026-06-15T18:00:00Z"];
    expect(isIdle(Date.parse("2026-06-15T10:00:00Z"), ks)).toBe(true);
    expect(isIdle(Date.parse("2026-06-15T17:00:00Z"), ks)).toBe(false); // T-60 of 2nd match
  });
});
