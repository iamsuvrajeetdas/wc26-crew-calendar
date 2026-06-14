// F1 (and future series) demand probe — the done-page upvote.
// A row in series_votes = a friend wants that series tracked next. These pure
// helpers keep the /api/vote route thin and the rules unit-testable.

export const KNOWN_SERIES = ["f1"] as const;
export type Series = (typeof KNOWN_SERIES)[number];

// Whitelist guard: `series` is the only user-supplied field on the vote path,
// so reject anything not on the list (422) before it can reach the table.
export function isKnownSeries(s: unknown): s is Series {
  return typeof s === "string" && (KNOWN_SERIES as readonly string[]).includes(s);
}

// Toggle: a second tap undoes the vote. Pure decision fn so the rule is tested
// independently of Supabase.
export function nextVoteAction(alreadyVoted: boolean): "insert" | "delete" {
  return alreadyVoted ? "delete" : "insert";
}

// Cold-start guard: hide the tally below a threshold so "0 of the crew want F1"
// never reads as anti-social-proof (mirrors the Hall-of-Fame "be the first"
// launch state). Returns null when the count should stay hidden.
export const TALLY_REVEAL_THRESHOLD = 3;
export function tallyLabel(count: number): string | null {
  return count >= TALLY_REVEAL_THRESHOLD ? `${count} of the crew want F1 next` : null;
}
