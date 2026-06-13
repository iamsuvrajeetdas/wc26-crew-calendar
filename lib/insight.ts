// "Insight of the day" — genuine talking points computed from OUR OWN result
// data (facts: scores + scorer lists). No invented analysis, nothing copied:
// just tallies the crew can drop in the group chat. Returns 1-2 lines.

import type { Match } from "./types";

function cleanScorer(s: string): { player: string; og: boolean } {
  const og = /\(OG\)/i.test(s);
  // strip trailing minute markers like " 45'+5'", " 90'+8'", " 31'", and "(OG)"
  const player = s.replace(/\(OG\)/i, "").replace(/\s+\d{1,3}'(\+\d{1,2}')?\s*$/g, "").trim();
  return { player, og };
}

export function computeInsights(finals: Match[]): string[] {
  if (finals.length === 0) return [];
  const lines: string[] = [];

  // Top scorer across all finished matches (own goals excluded).
  const goals = new Map<string, number>();
  for (const m of finals) {
    for (const raw of m.scorers ?? []) {
      const { player, og } = cleanScorer(raw);
      if (og || !player) continue;
      goals.set(player, (goals.get(player) ?? 0) + 1);
    }
  }
  const top = [...goals.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 2) lines.push(`🥇 Golden Boot race: ${top[0]} leads with ${top[1]} goals`);

  // Biggest win so far (by margin).
  let big: { m: Match; margin: number } | null = null;
  for (const m of finals) {
    if (!m.score) continue;
    const margin = Math.abs(m.score.home - m.score.away);
    if (!big || margin > big.margin) big = { m, margin };
  }
  if (big && big.margin >= 2) {
    const s = big.m.score!;
    lines.push(`💥 Biggest hammering: ${big.m.home.name} ${s.home}-${s.away} ${big.m.away.name}`);
  }

  // Goal-fest: most goals in one match (only if it beats the biggest-win line).
  let fest: { m: Match; total: number } | null = null;
  for (const m of finals) {
    if (!m.score) continue;
    const total = m.score.home + m.score.away;
    if (!fest || total > fest.total) fest = { m, total };
  }
  if (fest && fest.total >= 5 && lines.length < 2) {
    const s = fest.m.score!;
    lines.push(`🎆 Goal-fest: ${fest.m.home.code} ${s.home}-${s.away} ${fest.m.away.code} (${fest.total} goals)`);
  }

  // Fallback: tournament goal count.
  if (lines.length === 0) {
    const total = finals.reduce((n, m) => n + (m.score ? m.score.home + m.score.away : 0), 0);
    lines.push(`⚽ ${total} goals in ${finals.length} matches so far — averaging ${(total / finals.length).toFixed(1)} a game`);
  }
  return lines.slice(0, 2);
}
