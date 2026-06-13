import { describe, expect, it } from "vitest";
import { charm } from "./charms";

describe("charm", () => {
  it("crown for the founder, cute charms for the founding 25, plain after", () => {
    expect(charm(0)).toBe("👑");
    expect(charm(1)).toBe("⭐");
    expect(charm(24)).not.toBe("");  // 25th founder still charmed
    expect(charm(25)).toBe("");      // friends-of-friends wave: no charm
    expect(charm(99)).toBe("");
    expect(charm(-1)).toBe("");
  });

  it("all 25 founding charms are distinct", () => {
    const charms = Array.from({ length: 25 }, (_, i) => charm(i));
    expect(new Set(charms).size).toBe(25);
  });
});
