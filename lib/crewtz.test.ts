import { describe, expect, it } from "vitest";
import { isValidTz, kickoffLocal } from "./crewtz";

describe("isValidTz", () => {
  it("accepts real IANA zones, rejects junk", () => {
    expect(isValidTz("America/New_York")).toBe(true);
    expect(isValidTz("Asia/Kolkata")).toBe(true);
    expect(isValidTz("Europe/London")).toBe(true);
    expect(isValidTz("Not/AZone")).toBe(false);
    expect(isValidTz("")).toBe(false);
    expect(isValidTz(null)).toBe(false);
    expect(isValidTz(undefined)).toBe(false);
  });
});

describe("kickoffLocal per-user timezone", () => {
  const iso = "2026-06-13T19:00:00Z"; // QAT vs SUI kickoff
  it("renders the SAME instant differently per zone", () => {
    const ist = kickoffLocal(iso, "Asia/Kolkata");
    const ny = kickoffLocal(iso, "America/New_York");
    const lon = kickoffLocal(iso, "Europe/London");
    expect(ist).not.toBe(ny);
    expect(ist).toContain("12:30"); // 00:30 next day IST
    expect(ny).toContain("3:00");   // 15:00 EDT
    expect(lon).toContain("8:00");  // 20:00 BST
  });
  it("falls back to crew default for invalid/missing tz (no throw)", () => {
    const bad = kickoffLocal(iso, "Garbage/Zone");
    const none = kickoffLocal(iso);
    expect(bad).toBe(none); // both use CREW_TZ default
    expect(typeof bad).toBe("string");
  });
});
