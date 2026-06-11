"use client";

// The hype strip: when a match is LIVE it's a pulsing red scoreboard with the
// real score from our DB; otherwise a ticking countdown to the next kickoff.
// Polls /api/scoreboard every 60s; clock ticks every second client-side.

import { useEffect, useState } from "react";
import { flagFor } from "@/lib/flags-emoji";

interface LiveMatch {
  home_code: string;
  away_code: string;
  score: { home: number; away: number } | null;
  clock: { kind: string; minute?: number; stoppage?: number } | null;
  state: string;
}
interface NextMatch {
  home_code: string;
  away_code: string;
  kickoff_utc: string;
  group_name: string | null;
  stage: string;
}

function clockLabel(c: LiveMatch["clock"], state: string): string {
  if (state === "penalties" || c?.kind === "pens") return "PENS";
  if (c?.kind === "ht") return "HT";
  if (c?.minute) return `${c.minute}'${c.stoppage ? `+${c.stoppage}` : ""}`;
  return "LIVE";
}

export default function LiveStrip() {
  const [live, setLive] = useState<LiveMatch[]>([]);
  const [next, setNext] = useState<NextMatch | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const load = () =>
      fetch("/api/scoreboard")
        .then((r) => r.json())
        .then((d) => {
          setLive(d.live ?? []);
          setNext(d.next ?? null);
        })
        .catch(() => {});
    load();
    const poll = setInterval(load, 60_000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  if (live.length > 0) {
    return (
      <div className="live-strip" role="status">
        <span className="live-dot" aria-hidden="true" />
        <b>LIVE</b>
        {live.map((m, i) => (
          <span key={i} className="live-score">
            {flagFor(m.home_code)} {m.home_code} <b>{m.score ? `${m.score.home}-${m.score.away}` : "0-0"}</b>{" "}
            {m.away_code} {flagFor(m.away_code)} · {clockLabel(m.clock, m.state)}
          </span>
        ))}
      </div>
    );
  }

  if (next) {
    const diff = Math.max(0, Date.parse(next.kickoff_utc) - now);
    const h = Math.floor(diff / 3600_000);
    const mm = String(Math.floor((diff % 3600_000) / 60_000)).padStart(2, "0");
    const ss = String(Math.floor((diff % 60_000) / 1000)).padStart(2, "0");
    return (
      <div className="live-strip next" role="status">
        ⏱ NEXT KICKOFF{" "}
        <b>
          {flagFor(next.home_code)} {next.home_code} vs {next.away_code} {flagFor(next.away_code)}
        </b>{" "}
        in{" "}
        <b className="countdown">
          {h}:{mm}:{ss}
        </b>
      </div>
    );
  }
  return null;
}
