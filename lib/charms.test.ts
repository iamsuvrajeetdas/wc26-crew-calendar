import { describe, expect, it } from "vitest";
import { charm } from "./charms";

describe("charm", () => {
  it("crown for the founder, cute charms for the early cohort, plain after", () => {
    expect(charm(0)).toBe("👑");
    expect(charm(1)).toBe("⭐");
    expect(charm(11)).not.toBe("");
    expect(charm(12)).toBe("");   // friends-of-friends wave: no charm
    expect(charm(99)).toBe("");
    expect(charm(-1)).toBe("");
  });
});
