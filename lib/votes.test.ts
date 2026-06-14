import { describe, expect, it } from "vitest";
import { isKnownSeries, nextVoteAction, tallyLabel, TALLY_REVEAL_THRESHOLD } from "./votes";

describe("isKnownSeries (injection guard)", () => {
  it("accepts whitelisted series, rejects everything else", () => {
    expect(isKnownSeries("f1")).toBe(true);
    expect(isKnownSeries("cricket")).toBe(false); // not built — would be junk in the table
    expect(isKnownSeries("F1")).toBe(false); // case-sensitive: only the normalized form
    expect(isKnownSeries("")).toBe(false);
    expect(isKnownSeries(null)).toBe(false);
    expect(isKnownSeries(42)).toBe(false);
    expect(isKnownSeries("'; drop table friends;--")).toBe(false);
  });
});

describe("nextVoteAction (toggle semantics)", () => {
  it("first tap inserts, second tap deletes", () => {
    expect(nextVoteAction(false)).toBe("insert");
    expect(nextVoteAction(true)).toBe("delete");
  });
});

describe("tallyLabel (cold-start guard)", () => {
  it("hides the count below the reveal threshold (no anti-social-proof)", () => {
    expect(tallyLabel(0)).toBeNull();
    expect(tallyLabel(TALLY_REVEAL_THRESHOLD - 1)).toBeNull();
  });
  it("shows the count at or above the threshold", () => {
    expect(tallyLabel(TALLY_REVEAL_THRESHOLD)).toBe(`${TALLY_REVEAL_THRESHOLD} of the crew want F1 next`);
    expect(tallyLabel(23)).toBe("23 of the crew want F1 next");
  });
});
