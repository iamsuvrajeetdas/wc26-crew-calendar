// Founding-crew charms: the earlier you joined, the rarer your badge. Rank is
// 0-based join order (by claimed_at). The very first gets the crown; the
// founding 25 each get a distinct cute charm (the crew was locked at 25 to
// start); later joiners (friends-of-friends) are plain. Pure display — never
// mutates the stored name.

const PALETTE = [
  "👑", "⭐", "🔥", "💎", "🌟", "⚡", "🦋", "🍀", "🌈", "🐯",
  "🦁", "🎯", "🚀", "🦊", "🐺", "🦅", "🐬", "🐢", "🐙", "🦈",
  "🍕", "🎮", "🪐", "🌋", "🦄",
];

/** rank 0 = first to join. The founding 25 are charmed; "" after that. */
export function charm(rank: number): string {
  return rank >= 0 && rank < PALETTE.length ? PALETTE[rank] : "";
}
