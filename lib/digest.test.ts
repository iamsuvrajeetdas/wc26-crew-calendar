import { describe, expect, it } from "vitest";
import { isFriendDue } from "./digest";

// Each friend gets their digest at ~10am THEIR local time, once per local day.
describe("isFriendDue (per-timezone delivery)", () => {
  const istMs = Date.parse("2026-06-15T04:30:00Z"); // 10:00 IST
  const nyMs = Date.parse("2026-06-15T14:00:00Z"); // 10:00 EDT

  it("due at local 10am when not sent today", () => {
    expect(isFriendDue({ timezone: "Asia/Kolkata", last_digest_day: null }, istMs)).toBe(true);
    expect(isFriendDue({ timezone: "America/New_York", last_digest_day: null }, nyMs)).toBe(true);
  });
  it("not due once today's local digest was already sent", () => {
    expect(isFriendDue({ timezone: "Asia/Kolkata", last_digest_day: "2026-06-15" }, istMs)).toBe(false);
  });
  it("not due outside the 10am local hour", () => {
    const istNoon = Date.parse("2026-06-15T06:30:00Z"); // 12:00 IST
    expect(isFriendDue({ timezone: "Asia/Kolkata", last_digest_day: null }, istNoon)).toBe(false);
  });
  it("each zone fires independently — IST not due at NY's 10am", () => {
    expect(isFriendDue({ timezone: "Asia/Kolkata", last_digest_day: null }, nyMs)).toBe(false); // 19:30 IST
  });
  it("invalid/missing tz falls back to the crew default (IST)", () => {
    expect(isFriendDue({ timezone: null, last_digest_day: null }, istMs)).toBe(true);
  });
});
