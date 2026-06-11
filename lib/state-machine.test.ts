import { describe, expect, it } from "vitest";
import { applyTransition, canTransition } from "./state-machine";

describe("transition whitelist (Eng A2 — these FAIL under a monotonic rank guard)", () => {
  it("allows the happy path", () => {
    expect(canTransition("scheduled", "lineups")).toBe(true);
    expect(canTransition("lineups", "live")).toBe(true);
    expect(canTransition("live", "final")).toBe(true);
    expect(canTransition("live", "extra_time")).toBe(true);
    expect(canTransition("extra_time", "penalties")).toBe(true);
    expect(canTransition("penalties", "final")).toBe(true);
  });
  it("allows scheduled→live when lineups were never found", () => {
    expect(canTransition("scheduled", "live")).toBe(true);
  });
  it("allows BACKWARD/LATERAL required moves", () => {
    expect(canTransition("live", "abandoned")).toBe(true);
    expect(canTransition("lineups", "postponed")).toBe(true);
    expect(canTransition("postponed", "scheduled")).toBe(true); // rescheduled
    expect(canTransition("abandoned", "scheduled")).toBe(true); // replay
  });
  it("final is terminal and sticky (Eng A3)", () => {
    expect(canTransition("final", "live")).toBe(false);
    expect(canTransition("final", "scheduled")).toBe(false);
    expect(canTransition("final", "abandoned")).toBe(false);
  });
  it("rejects off-whitelist glitches without throwing", () => {
    expect(applyTransition("scheduled", "penalties")).toEqual({
      next: "scheduled",
      changed: false,
      rejected: true,
    });
  });
  it("same-state refresh is a no-op transition (VAR score change = data, not state)", () => {
    expect(applyTransition("live", "live")).toEqual({ next: "live", changed: false, rejected: false });
  });
});
