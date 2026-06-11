import { describe, expect, it } from "vitest";
import { DEFAULT_DAILY_WRITE_BUDGET, effectiveCadence, isLockedOut } from "./quota";

const day = (h: number) => Date.parse(`2026-06-15T${String(h).padStart(2, "0")}:00:00Z`);
const q = (writes: number) => ({ dayUtc: "2026-06-15", writes, budget: DEFAULT_DAILY_WRITE_BUDGET });

describe("daily write budget auto-degrade (Eng E1 — load-bearing per decision #43)", () => {
  it("keeps 2-min cadence under 50% burn", () => {
    expect(effectiveCadence(q(3000), day(10))).toBe(2);
  });
  it("degrades to 5 min when 50% burned before 12:00 UTC", () => {
    expect(effectiveCadence(q(4100), day(10))).toBe(5);
  });
  it("does NOT early-degrade after 12:00 UTC (budget is on pace)", () => {
    expect(effectiveCadence(q(4100), day(15))).toBe(2);
  });
  it("over budget always degrades", () => {
    expect(effectiveCadence(q(8100), day(20))).toBe(5);
  });
  it("lockout threshold at 120% — runbook territory", () => {
    expect(isLockedOut(q(9500))).toBe(false);
    expect(isLockedOut(q(9700))).toBe(true);
  });
});
