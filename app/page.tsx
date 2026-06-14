"use client";

// Invite page — TYPE-YOUR-NAME flow: one input, one button. The crew list
// below is the guestbook (who's already in). Unique-name conflict → friendly
// 409 state. Cap handled server-side.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PitchRun from "@/components/PitchRun";
import LiveStrip from "@/components/LiveStrip";
import { FOUNDER_IG, FOUNDER_IG_URL } from "@/lib/config";

export default function InvitePage() {
  const router = useRouter();
  const [crew, setCrew] = useState<{ name: string; charm: string }[] | null>(null);
  const [hof, setHof] = useState<string[]>([]);
  const [cap, setCap] = useState(35);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  useEffect(() => {
    fetch("/api/friends")
      .then((r) => r.json())
      .then((d) => {
        setCrew((d.friends ?? []).map((f: { name: string; charm?: string }) => ({ name: f.name, charm: f.charm ?? "" })));
        setHof((d.hallOfFame ?? []).map((h: { name: string }) => h.name));
        if (d.cap) setCap(d.cap);
      })
      .catch(() => setCrew([]));
  }, []);

  const medal = (rank: number) => (rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : "📣");

  const go = async () => {
    if (name.trim().length < 2 || claiming) return;
    setClaiming(true);
    setError(null);
    try {
      const res = await fetch("/api/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
      const d = await res.json();
      if (res.status === 409) {
        setError(`"${d.name}" is already in the crew — that you? Use your personal link (saved on your device), or pick a different name.`);
        return;
      }
      if (!res.ok) throw new Error(d.error);
      router.push(`/pick/${d.token}`);
    } catch (e) {
      setError(e instanceof Error && e.message.length < 80 ? e.message : "Something hiccuped — hit GO again.");
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="shell">
      <PitchRun />
      <header className="hero" style={{ position: "relative" }}>
        <div className="balls" aria-hidden="true">
          <i style={{ left: "8%", top: "20%" }}>⚽</i>
          <i style={{ right: "10%", top: "8%" }}>⚽</i>
          <i style={{ right: "22%", bottom: "4%" }}>⚽</i>
        </div>
        <span className="kicker">⚽ World Cup 2026 · the crew calendar</span>
        <h1>
          Your World Cup,
          <br />
          in your calendar
        </h1>
        <p>
          Pick your teams &amp; matches once — your calendar reminds you before every kickoff, so you
          always know which game is when and can plan your day around it. Lineups an hour before,
          live score in the title, results after. Zero apps. Zero logins.
        </p>
      </header>

      <LiveStrip />

      <div className="ticker" aria-hidden="true">
        <span>
          🏟️ NEVER MISS KICKOFF — PLAN YOUR DAY AROUND THE MATCHES — 104 MATCHES · 48 TEAMS · 3 COUNTRIES —
          LINEUPS BEFORE KICKOFF — LIVE SCORES IN YOUR CALENDAR — KNOCKOUTS AUTO-FOLLOW YOUR TEAM —
          IT&apos;S ALL AUTOMATIC 🏟️
        </span>
      </div>

      <section className="panel">
        <h2>What your calendar does</h2>
        <p className="sub">Subscribe once. Then it just… happens.</p>
        <div className="feature-grid">
          <div className="feature"><span>⏰</span><b>Never miss kickoff</b><br />A reminder before every match you picked — plan your day around the games</div>
          <div className="feature"><span>📋</span><b>Lineups, 1h before kickoff</b><br />Starting XI + formation appear inside the event</div>
          <div className="feature"><span>🔴</span><b>Live score in the title</b><br />Your calendar becomes a scoreboard during play</div>
          <div className="feature"><span>⚽</span><b>Goal alerts</b><br />A goal pops a notification on your lockscreen</div>
          <div className="feature"><span>🎨</span><b>Colors = status</b><br />🟡 lineups in · 🔴 live · ⚫ full time</div>
          <div className="feature"><span>🏁</span><b>Result + highlights</b><br />Score, scorers and a highlights link at FT</div>
          <div className="feature"><span>🔮</span><b>All knockouts included</b><br />Every knockout match auto-added; names fill in as the bracket resolves</div>
          <div className="feature"><span>📣</span><b>Crew broadcasts</b><br />Watch-party calls straight to your calendar</div>
        </div>
      </section>

      <section className="panel">
        <h2>Type your name, kick off</h2>
        <p className="sub">That&apos;s the whole sign-up. Your name = your spot in the crew.</p>
        <div style={{ display: "flex", gap: 10 }}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && go()}
            placeholder="Your name…"
            aria-label="Your name"
            maxLength={24}
            autoComplete="given-name"
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 52,
              border: "2px solid var(--ink)",
              borderRadius: 12,
              padding: "0 14px",
              font: "inherit",
              fontWeight: 800,
              fontSize: 17,
            }}
          />
          <button className="big-btn" style={{ flex: "none", padding: "0 22px" }} onClick={go} disabled={claiming || name.trim().length < 2}>
            {claiming ? "…" : "GO ⚽"}
          </button>
        </div>
        {error && (
          <p style={{ color: "var(--card-red)", fontWeight: 700, marginBottom: 0 }}>{error}</p>
        )}
      </section>

      {crew && (
        <section className="panel hof">
          <h2>🏆 Hall of Fame</h2>
          <p className="sub">The crew who spread the word. Ranked by who posts first — top spots are scarce and forever.</p>
          {hof.length > 0 ? (
            <div className="hof-list">
              {hof.map((nm, i) => (
                <div key={nm} className={`hof-row${i < 3 ? " top" : ""}`}>
                  <span className="hof-rank">{medal(i + 1)} #{i + 1}</span>
                  <span className="hof-name">{nm}</span>
                  {i === 0 && <span className="hof-first">first to post</span>}
                </div>
              ))}
            </div>
          ) : (
            <div className="hof-open">
              <div className="hof-slot1">🥇 #1 — OPEN · be the first, this spot is forever</div>
              <div className="hof-slot-row">
                <span>🥈 #2 open</span>
                <span>🥉 #3 open</span>
              </div>
            </div>
          )}
          <p className="hof-host">
            🎬 Hosted by{" "}
            <a href={FOUNDER_IG_URL} target="_blank" rel="noreferrer">@{FOUNDER_IG}</a>
          </p>
          <a className="hof-cta" href={FOUNDER_IG_URL} target="_blank" rel="noreferrer">
            📣 Post a story · tag @{FOUNDER_IG} → claim your spot
          </a>
          <p className="hof-fine">+ early access to the next tracker</p>
        </section>
      )}

      {crew && crew.length > 0 && (
        <section className="panel">
          <h2>The crew so far</h2>
          <p className="sub">
            {crew.length}/{cap} in
            {cap - crew.length > 0
              ? ` · ${cap - crew.length} ${cap - crew.length === 1 ? "slot" : "slots"} left`
              : " · filling fast"}
            .
          </p>
          <div className="chips">
            {crew.map((m) => (
              <span key={m.name} className={`chip ${m.charm ? "founder" : "rookie"}`} style={{ cursor: "default" }}>
                {m.charm ? m.charm + " " : ""}{m.name}
              </span>
            ))}
          </div>
          <p className="founder-note">
            🌟 The gold names are the <b>founding crew</b> — the first 25 who showed up early. We locked
            it at 25 to keep things tight, but word&apos;s getting around, so I&apos;ve opened up a few
            more spots. Thanks for being here first. 🙏
            <span className="founder-sign">— Suvrajeet Das</span>
          </p>
        </section>
      )}

      <p style={{ fontSize: 13, textAlign: "center", opacity: 0.85 }}>
        Not using Google Calendar? You&apos;ll get an .ics file too (no live updates).
      </p>
      <p className="crew-foot">⚽ Made for the crew · World Cup 2026</p>
    </div>
  );
}
