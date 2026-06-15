import { describe, expect, it } from "vitest";
import { isValidTz, kickoffLocal, digestKickoff, tzLabel, localDateInTz, localHourInTz } from "./crewtz";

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
    // Unified friendly labels (now shared with the digest, not "GMT-4").
    expect(ist).toContain("IST");
    expect(ny).toContain("ET");
    expect(lon).toContain("UK");
  });
  it("falls back to crew default for invalid/missing tz (no throw)", () => {
    const bad = kickoffLocal(iso, "Garbage/Zone");
    const none = kickoffLocal(iso);
    expect(bad).toBe(none); // both use CREW_TZ default
    expect(typeof bad).toBe("string");
  });
});

describe("localDateInTz / localHourInTz", () => {
  it("local date crosses the day boundary by zone", () => {
    const iso = "2026-06-15T02:00:00Z"; // 07:30 IST Jun 15 / 19:00 PDT Jun 14
    expect(localDateInTz(iso, "Asia/Kolkata")).toBe("2026-06-15");
    expect(localDateInTz(iso, "America/Los_Angeles")).toBe("2026-06-14");
  });
  it("local hour is zone-relative", () => {
    const iso = "2026-06-15T04:30:00Z"; // 10:00 IST / 00:30 EDT
    expect(localHourInTz(iso, "Asia/Kolkata")).toBe(10);
    expect(localHourInTz(iso, "America/New_York")).toBe(0);
  });
  it("falls back to crew default for invalid tz (no throw)", () => {
    const iso = "2026-06-15T04:30:00Z";
    expect(localHourInTz(iso, "Garbage/Zone")).toBe(localHourInTz(iso, "Asia/Kolkata"));
  });
});

describe("digestKickoff friendly labels (digest-only, not the frozen path)", () => {
  const iso = "2026-06-15T16:00:00Z";
  it("uses clean regional labels, not GMT offsets", () => {
    expect(digestKickoff(iso, "Asia/Kolkata")).toContain("IST");
    expect(digestKickoff(iso, "America/New_York")).toContain("ET");
    expect(digestKickoff(iso, "America/Los_Angeles")).toContain("PT");
    expect(digestKickoff(iso, "Europe/London")).toContain("UK");
  });
  it("renders a non-empty label for an unmapped zone (no crash)", () => {
    expect(tzLabel("Africa/Nairobi", new Date(iso)).length).toBeGreaterThan(0);
  });
  it("legacy alias Asia/Calcutta maps to IST (not GMT+5:30) — 29 of the crew use it", () => {
    expect(tzLabel("Asia/Calcutta", new Date(iso))).toBe("IST");
    expect(digestKickoff(iso, "Asia/Calcutta")).toContain("IST");
  });
});
