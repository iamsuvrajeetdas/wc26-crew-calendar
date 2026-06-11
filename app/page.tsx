"use client";

// Invite page — one job: claim your name (Design spec §Identity model).
// Hierarchy: what this is (one sentence) → name grid → ICS footer.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import WakaPlayer from "@/components/WakaPlayer";

interface FriendChip {
  name: string;
  claimed: boolean;
}

export default function InvitePage() {
  const router = useRouter();
  const [friends, setFriends] = useState<FriendChip[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/friends")
      .then((r) => r.json())
      .then((d) => setFriends(d.friends ?? []))
      .catch(() => setError("Couldn't load the crew list — try again."));
  }, []);

  const claim = async (name: string) => {
    setClaiming(name);
    setError(null);
    try {
      const res = await fetch("/api/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const d = await res.json();
      if (res.status === 409) {
        setError(`"${name}" is taken — that you? Open your personal link, or tell the group admin.`);
        return;
      }
      if (!res.ok) throw new Error(d.error);
      router.push(`/pick/${d.token}`);
    } catch {
      setError("Something hiccuped — tap your name again.");
    } finally {
      setClaiming(null);
    }
  };

  return (
    <div className="shell">
      <WakaPlayer />
      <header className="hero">
        <span className="kicker">⚽ World Cup 2026 · the crew calendar</span>
        <h1>
          Your World Cup,
          <br />
          in your calendar
        </h1>
        <p>
          Pick your teams &amp; matches once. Lineups land an hour before kickoff, the score lives in the
          event title, results after. Zero apps. Zero logins.
        </p>
      </header>

      <div className="ticker" aria-hidden="true">
        <span>
          🏟️ 104 MATCHES · 48 TEAMS · 3 COUNTRIES — LINEUPS BEFORE KICKOFF — LIVE SCORES IN YOUR CALENDAR —
          KNOCKOUTS AUTO-FOLLOW YOUR TEAM — IT&apos;S ALL AUTOMATIC 🏟️
        </span>
      </div>

      <section className="panel">
        <h2>Tap your name</h2>
        <p className="sub">That&apos;s the whole sign-up.</p>
        {error && <p style={{ color: "var(--card-red)", fontWeight: 700 }}>{error}</p>}
        {!friends && !error && <p className="sub">Loading the crew…</p>}
        {friends && friends.length === 0 && (
          <p className="sub">No names seeded yet — the group admin adds the crew list, then this grid fills up.</p>
        )}
        <div className="name-grid">
          {friends?.map((f) => (
            <button
              key={f.name}
              className={`name-btn${f.claimed ? " claimed" : ""}`}
              onClick={() => claim(f.name)}
              disabled={claiming !== null}
            >
              {claiming === f.name ? "…" : f.name}
            </button>
          ))}
        </div>
        <p className="sub" style={{ marginTop: 12 }}>
          Already claimed yours? Your personal link still works — it was saved on this device too.
        </p>
      </section>

      <p style={{ fontSize: 13, textAlign: "center", opacity: 0.85 }}>
        Not using Google Calendar? Each crew member also gets an .ics file (no live updates) after picking.
      </p>
    </div>
  );
}
