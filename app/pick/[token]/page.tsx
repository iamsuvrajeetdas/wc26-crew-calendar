"use client";

// The picker — Design spec hierarchy: (1) follow-team chips grouped A-L,
// (2) match list anchored to next kickoff, past matchdays collapsed,
// (3) knockout placeholders last. Times render in the VIEWER's timezone
// client-side. 44px+ targets. Sticky bottom bar.

import { use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import LiveStrip from "@/components/LiveStrip";
import { flagFor } from "@/lib/flags-emoji";

interface MatchRow {
  id: string;
  kickoff_utc: string;
  stage: string;
  group_name: string | null;
  home_code: string;
  away_code: string;
  home_placeholder: boolean;
  away_placeholder: boolean;
  state: string;
}
interface Team {
  code: string;
  name: string;
  group: string;
}
interface PickerData {
  name: string;
  matches: MatchRow[];
  teams: Team[];
  picks: string[];
  follows: string[];
}

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

// Staged reassurance while /api/picks provisions the Google calendar + writes
// every event (35-200 serial Google calls — up to ~a minute on first build).
// The messages advance on a timer so the wait never looks frozen.
const BUILD_MSGS = [
  "Creating your personal calendar…",
  "Adding your teams and matches…",
  "Writing every kickoff into Google Calendar…",
  "Setting up reminders + live scores…",
  "Almost there — first build takes a moment…",
];

export default function PickerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [data, setData] = useState<PickerData | null>(null);
  const [picks, setPicks] = useState<Set<string>>(new Set());
  const [follows, setFollows] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confetti, setConfetti] = useState(false);
  const [built, setBuilt] = useState(false);
  const [buildStep, setBuildStep] = useState(0);

  useEffect(() => {
    fetch(`/api/picker?token=${token}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).error);
        return r.json();
      })
      .then((d: PickerData) => {
        setData(d);
        setPicks(new Set(d.picks));
        setFollows(new Set(d.follows));
      })
      .catch(() => setError("This link doesn't look right — tap your name again from the group link."));
  }, [token]);

  // Advance the build messages while saving so the wait feels alive, not frozen.
  useEffect(() => {
    if (!saving) {
      setBuildStep(0);
      return;
    }
    const id = setInterval(() => setBuildStep((s) => Math.min(s + 1, BUILD_MSGS.length - 1)), 6000);
    return () => clearInterval(id);
  }, [saving]);

  const groups = useMemo(() => {
    const g = new Map<string, Team[]>();
    for (const t of data?.teams ?? []) {
      if (!g.has(t.group)) g.set(t.group, []);
      g.get(t.group)!.push(t);
    }
    return [...g.entries()];
  }, [data]);

  const { upcomingDays, pastDays, knockouts } = useMemo(() => {
    const now = Date.now();
    const byDay = new Map<string, MatchRow[]>();
    const ko: MatchRow[] = [];
    for (const m of data?.matches ?? []) {
      if (m.home_placeholder || m.away_placeholder) {
        ko.push(m);
        continue;
      }
      const day = dayFmt.format(new Date(m.kickoff_utc));
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day)!.push(m);
    }
    const days = [...byDay.entries()];
    const past: typeof days = [];
    const upcoming: typeof days = [];
    for (const [day, list] of days) {
      const allDone = list.every((m) => Date.parse(m.kickoff_utc) < now - 3 * 3600_000);
      (allDone ? past : upcoming).push([day, list]);
    }
    return { upcomingDays: upcoming, pastDays: past, knockouts: ko };
  }, [data]);

  const togglePick = (id: string) =>
    setPicks((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleFollow = (code: string) =>
    setFollows((s) => {
      const n = new Set(s);
      if (n.has(code)) n.delete(code);
      else n.add(code);
      return n;
    });

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/picks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, picks: [...picks], follows: [...follows] }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setBuilt(true);
      setConfetti(true);
      setTimeout(() => router.push(`/done/${token}`), 1100);
    } catch {
      setError("Save hiccuped — tap the big button again.");
      setSaving(false);
    }
  };

  if (error && !data) {
    return (
      <div className="shell">
        <div className="panel">
          <h2>Hmm.</h2>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  const renderRow = (m: MatchRow) => (
    <button key={m.id} className={`match-row${picks.has(m.id) ? " on" : ""}`} onClick={() => togglePick(m.id)}>
      <span className="check">{picks.has(m.id) ? "✓" : ""}</span>
      <span className="teams">
        {flagFor(m.home_code)} {m.home_code} <span style={{ opacity: 0.5 }}>vs</span> {m.away_code} {flagFor(m.away_code)}
        <div className="meta">{m.group_name ?? m.stage}</div>
      </span>
      <span className="time">
        {timeFmt.format(new Date(m.kickoff_utc))}
        <div className="meta">{dayFmt.format(new Date(m.kickoff_utc))}</div>
      </span>
    </button>
  );

  return (
    <div className="shell">
      {saving && (
        <div className="build-overlay" role="status" aria-live="polite">
          <div className="build-card">
            <div className={`build-ball${built ? " done" : ""}`} aria-hidden="true">{built ? "🎉" : "⚽"}</div>
            <h2>{built ? "You're all set!" : "Building your calendar…"}</h2>
            <p className="build-msg">{built ? "Opening your calendar…" : BUILD_MSGS[buildStep]}</p>
            {!built && (
              <div className="build-bar">
                <span />
              </div>
            )}
            <p className="build-fine">One-time setup — the first build can take up to a minute. Keep this page open.</p>
          </div>
        </div>
      )}

      {confetti && (
        <div className="confetti" aria-hidden="true">
          {Array.from({ length: 40 }, (_, i) => (
            <i
              key={i}
              style={{
                left: `${(i * 53) % 100}%`,
                background: i % 3 === 0 ? "var(--gold)" : i % 3 === 1 ? "var(--pitch-bright)" : "#fff",
                animationDelay: `${(i % 10) * 0.07}s`,
              }}
            />
          ))}
        </div>
      )}

      <header className="hero" style={{ paddingBottom: 0 }}>
        <span className="kicker">⚽ {data ? `${data.name}'s picks` : "loading…"}</span>
        <h1 style={{ fontSize: "clamp(30px,9vw,42px)" }}>Build your tournament</h1>
      </header>
      <LiveStrip />

      <section className="panel">
        <h2>Follow your teams</h2>
        <p className="sub">Fastest way — every match they play (knockouts included) lands automatically.</p>
        {groups.map(([group, teams]) => (
          <div key={group}>
            <div className="group-label">{group}</div>
            <div className="chips">
              {teams.map((t) => (
                <button
                  key={t.code}
                  className={`chip${follows.has(t.code) ? " on" : ""}`}
                  onClick={() => toggleFollow(t.code)}
                  title={t.name}
                >
                  {flagFor(t.code)} {t.code}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="panel">
        <h2>Or cherry-pick matches</h2>
        <p className="sub">Times shown in YOUR timezone. Starting at the next kickoff.</p>
        {pastDays.length > 0 && (
          <details className="past">
            <summary>▸ {pastDays.length} earlier matchday{pastDays.length > 1 ? "s" : ""} (done)</summary>
            {pastDays.map(([day, list]) => (
              <div key={day}>
                <div className="day-header">{day} ✓</div>
                {list.map(renderRow)}
              </div>
            ))}
          </details>
        )}
        {upcomingDays.map(([day, list]) => (
          <div key={day}>
            <div className="day-header">{day}</div>
            {list.map(renderRow)}
          </div>
        ))}
      </section>

      <section className="panel">
        <h2>Knockout bracket</h2>
        <p className="sub">
          Already yours — every knockout match is added to your calendar automatically, and events rename
          themselves as the bracket fills in. Nothing to pick here. 🎁
        </p>
        {knockouts.map(renderRow)}
      </section>

      {error && <p style={{ color: "#fff", fontWeight: 800 }}>{error}</p>}

      <div className="sticky-bar">
        <div className="count">
          {follows.size} teams
          <br />
          {picks.size} matches
        </div>
        <button className="big-btn" onClick={save} disabled={saving || (picks.size === 0 && follows.size === 0)}>
          {saving ? "Building…" : "Build my calendar ⚽"}
        </button>
      </div>
    </div>
  );
}
