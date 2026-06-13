// Founding-crew charms: the earlier you joined, the rarer your badge. Rank is
// 0-based join order (by claimed_at). The very first gets the crown; the early
// cohort each get a distinct cute charm; later joiners (friends-of-friends) are
// plain. Pure display — never mutates the stored name.

const PALETTE = ["👑", "⭐", "🔥", "💎", "🌟", "⚡", "🦋", "🍀", "🌈", "🐯", "🦁", "🎯"];

/** rank 0 = first to join. Returns "" once past the founding cohort. */
export function charm(rank: number): string {
  return rank >= 0 && rank < PALETTE.length ? PALETTE[rank] : "";
}
