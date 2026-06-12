"use client";

// The bottom-of-page kickabout: a spinning ball sprints across the pitch with
// a ragtag crew of runners chasing it, forever. Pure CSS animation, fixed
// layer, pointer-events none, killed by prefers-reduced-motion in globals.

const RUNNERS = [
  { emoji: "🏃", delay: 0.5, size: 30, bottom: 8, dur: 13 },
  { emoji: "🏃🏽‍♀️", delay: 1.0, size: 26, bottom: 18, dur: 13.6 },
  { emoji: "🏃🏿", delay: 1.6, size: 32, bottom: 4, dur: 14.2 },
  { emoji: "🏃🏻‍♂️", delay: 2.3, size: 24, bottom: 22, dur: 14.8 },
  { emoji: "🏃🏾‍♀️", delay: 3.1, size: 28, bottom: 12, dur: 15.5 },
];

export default function PitchRun() {
  return (
    <div className="pitch-run" aria-hidden="true">
      <span className="runner ball" style={{ animationDuration: "12.5s" }}>
        <span className="spin">⚽</span>
      </span>
      {RUNNERS.map((r, i) => (
        <span
          key={i}
          className="runner"
          style={{
            animationDelay: `${r.delay}s`,
            animationDuration: `${r.dur}s`,
            fontSize: r.size,
            bottom: r.bottom,
          }}
        >
          <span className="bob" style={{ animationDelay: `${i * 0.13}s` }}>
            {r.emoji}
          </span>
        </span>
      ))}
    </div>
  );
}
