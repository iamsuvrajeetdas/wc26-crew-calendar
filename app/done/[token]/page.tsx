"use client";

// Done page — the conversion-critical handoff (Design F5/F6/F7/F10/F11/F15):
// progress state, add-calendar CTA, device-forked notification walkthrough
// with persisted step, webview escape hatch, verify-with-real-next-pick,
// first-alert expectation line, ICS footer.

import { use, useEffect, useMemo, useState } from "react";
import PitchRun from "@/components/PitchRun";
import { FOUNDER_IG, FOUNDER_IG_URL } from "@/lib/config";

type Device = "google-app" | "ios" | "android";

interface DoneData {
  name: string;
  calendarReady: boolean;
  calendarId: string | null;
  nextPick: { home_code: string; away_code: string; kickoff_utc: string } | null;
  counts: { picks: number; follows: number };
  f1?: { count: number; voted: boolean };
}

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

function detectDevice(): Device {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "google-app";
}

function inWebview(): boolean {
  const ua = navigator.userAgent;
  return /WhatsApp|FBAN|FBAV|Instagram|Line\//i.test(ua) || (/iPhone/.test(ua) && !/Safari/i.test(ua));
}

export default function DonePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [data, setData] = useState<DoneData | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [device, setDevice] = useState<Device>("google-app");
  const [webview, setWebview] = useState(false);
  const [step, setStep] = useState(1);
  const [hof, setHof] = useState<string[]>([]);

  useEffect(() => {
    setDevice((localStorage.getItem("wc26_device") as Device) ?? detectDevice());
    setWebview(inWebview());
    setStep(Number(localStorage.getItem("wc26_step") ?? 1));
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = () =>
      fetch(`/api/done?token=${token}`)
        .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
        .then(({ ok, d }) => {
          if (stopped) return;
          // Bad/expired token or malformed payload: show a friendly state,
          // never crash on data.counts. Stop polling.
          if (!ok || d?.error || typeof d?.counts === "undefined") {
            setNotFound(true);
            return;
          }
          setData(d as DoneData);
          // Keep watching until the calendar is provisioned — the Add button
          // lights up by itself, no refresh needed.
          if (!d.calendarReady) timer = setTimeout(load, 8000);
        })
        .catch(() => {
          if (!stopped) timer = setTimeout(load, 15000);
        });
    load();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [token]);

  useEffect(() => {
    localStorage.setItem("wc26_step", String(step));
  }, [step]);
  useEffect(() => {
    localStorage.setItem("wc26_device", device);
  }, [device]);

  // Hall of Fame lives here (the add-to-calendar phase), not on the public landing.
  useEffect(() => {
    fetch("/api/friends")
      .then((r) => r.json())
      .then((d) => setHof((d.hallOfFame ?? []).map((h: { name: string }) => h.name)))
      .catch(() => {});
  }, []);
  const medal = (rank: number) => (rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : "📣");

  const cidLink = useMemo(() => {
    if (!data?.calendarId) return null;
    return `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(data.calendarId)}`;
  }, [data]);

  // Native Apple Calendar subscription — one tap, alarms baked in, no Google
  // account or syncselect. Works the moment picks are saved (no calendarReady wait).
  const [webcalLink, setWebcalLink] = useState<string | null>(null);
  useEffect(() => {
    setWebcalLink(`webcal://${location.host}/api/ics/${token}`);
  }, [token]);

  // Growth: invite a friend. Shares the JOIN url (homepage), never the personal
  // pick link — a friend should land on sign-up, not edit your picks.
  const [shared, setShared] = useState(false);
  const shareInvite = async () => {
    const url = location.origin;
    const text =
      "I'm tracking the World Cup right inside my calendar with the crew — fixtures, live scores, lineups, all automatic. Join the crew:";
    try {
      if (navigator.share) {
        await navigator.share({ title: "WC26 Crew Calendar", text, url });
      } else {
        await navigator.clipboard?.writeText(`${text} ${url}`);
        setShared(true);
        setTimeout(() => setShared(false), 3000);
      }
    } catch {
      /* share sheet dismissed — no-op */
    }
  };

  // F1 demand probe (B0): a supporting signal for the ~June 22 next-series gate.
  // Not a feature — one tap tells the founder to build it. Optimistic + toggle;
  // seeded once from the server so a poll can't clobber a fresh vote.
  const [f1, setF1] = useState<{ count: number; voted: boolean } | null>(null);
  const [f1Busy, setF1Busy] = useState(false);
  const [f1Err, setF1Err] = useState(false);
  useEffect(() => {
    if (f1 === null && data?.f1) setF1(data.f1);
  }, [data, f1]);

  const voteF1 = async () => {
    if (!f1 || f1Busy) return;
    setF1Err(false);
    setF1Busy(true);
    const prev = f1;
    setF1({ voted: !prev.voted, count: Math.max(0, prev.count + (prev.voted ? -1 : 1)) }); // optimistic
    try {
      const r = await fetch("/api/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, series: "f1" }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? "vote failed");
      setF1({ voted: Boolean(d.voted), count: Number(d.count ?? 0) });
    } catch {
      setF1(prev); // revert
      setF1Err(true);
    } finally {
      setF1Busy(false);
    }
  };

  // F1 subscription/opt-out — shown once F1 is live (FLAGS.f1). Until then the
  // upvote probe above stands in; the two are mutually exclusive.
  const [f1Sub, setF1Sub] = useState<{ built: boolean; available: boolean; hidden: boolean } | null>(null);
  const [f1SubBusy, setF1SubBusy] = useState(false);
  useEffect(() => {
    fetch(`/api/series?token=${token}`)
      .then((r) => r.json())
      .then((d) => setF1Sub({ built: Boolean(d.f1Built), available: Boolean(d.f1Available), hidden: Boolean(d.f1Hidden) }))
      .catch(() => {});
  }, [token]);

  const toggleF1Hidden = async () => {
    if (!f1Sub || f1SubBusy) return;
    setF1SubBusy(true);
    const nextHidden = !f1Sub.hidden;
    setF1Sub({ ...f1Sub, hidden: nextHidden }); // optimistic
    try {
      const r = await fetch(`/api/series?token=${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ series: "f1", hidden: nextHidden }),
      });
      if (!r.ok) throw new Error();
    } catch {
      setF1Sub({ ...f1Sub, hidden: !nextHidden }); // revert
    } finally {
      setF1SubBusy(false);
    }
  };

  const next = data?.nextPick;

  if (notFound) {
    return (
      <div className="shell">
        <PitchRun />
        <section className="panel">
          <h2>This link isn&apos;t valid</h2>
          <p className="sub">
            That calendar link doesn&apos;t match anyone in the crew — it may be mistyped or expired.
          </p>
          <a
            className="big-btn"
            style={{ display: "inline-block", padding: "14px 20px", textDecoration: "none" }}
            href="/"
          >
            Claim your spot ⚽
          </a>
        </section>
      </div>
    );
  }

  return (
    <div className="shell">
      <PitchRun />
      <header className="hero" style={{ paddingBottom: 0 }}>
        <span className="kicker">🎉 {data ? `${data.name} — picks locked` : "saving…"}</span>
        <h1 style={{ fontSize: "clamp(30px,9vw,42px)" }}>One last tap</h1>
        {data && (
          <p>
            {data.counts.follows} teams followed · {data.counts.picks} matches picked. Now connect the calendar —
            after this, everything is automatic.
          </p>
        )}
      </header>

      {webview && (
        <section className="panel" style={{ borderLeft: "6px solid var(--card-red)" }}>
          <h2>First: escape this in-app browser</h2>
          <p className="sub">
            You opened this inside a chat app — Google&apos;s calendar handoff breaks in here. Tap ⋯ (or share) and
            choose <b>“Open in browser”</b>, then come back to this page. Your progress is saved.
          </p>
        </section>
      )}

      <section className="panel">
        <h2>Your setup — 4 taps</h2>
        <p className="sub">
          Device:{" "}
          {(["google-app", "ios", "android"] as Device[]).map((d) => (
            <button
              key={d}
              className={`chip${device === d ? " on" : ""}`}
              style={{ minHeight: 36, padding: "4px 10px", marginRight: 6, fontSize: 13 }}
              onClick={() => setDevice(d)}
            >
              {d === "google-app" ? "Google Calendar app" : d === "ios" ? "iPhone (Apple Calendar)" : "Android"}
            </button>
          ))}
        </p>

        <div className={`step${step > 1 ? " done" : ""}`}>
          <span className="n">1</span>
          <p>
            <b>Add your calendar.</b>{" "}
            {device === "ios" ? (
              // Apple Calendar: native webcal subscription, ready immediately.
              <a className="big-btn" style={{ display: "inline-block", padding: "14px 20px", textDecoration: "none", animation: "pop 0.4s ease" }} href={webcalLink ?? "#"} onClick={() => setStep(2)}>
                Add to Apple Calendar 📅
              </a>
            ) : data?.calendarReady && cidLink ? (
              <a className="big-btn" style={{ display: "inline-block", padding: "14px 20px", textDecoration: "none", animation: "pop 0.4s ease" }} href={cidLink} target="_blank" rel="noreferrer" onClick={() => setStep(2)}>
                Add my calendar 📅
              </a>
            ) : (
              <em>Your calendar is being prepared — this page is watching and the button appears by itself (usually under a minute once the system is connected). Keep this link!</em>
            )}
          </p>
        </div>

        <div className={`step${step > 2 ? " done" : ""}`}>
          <span className="n">2</span>
          <p>
            <b>Turn on its notifications</b> (one time).{" "}
            {device === "google-app" &&
              "Google Calendar app → ☰ → Settings → tap the WC26 calendar → Notifications → add “At time of event”."}
            {device === "ios" &&
              "Already handled — reminders (1h before + at kickoff) are built into the subscription, so just tap “Subscribe” when Apple Calendar asks and keep alerts on. (Want the live score ticking in the title too? Switch to “Google Calendar app” above.)"}
            {device === "android" &&
              "Google Calendar app → ☰ → Settings → WC26 calendar → Notifications → “At time of event”."}{" "}
            <button className="chip" style={{ minHeight: 36, fontSize: 13 }} onClick={() => setStep(3)}>
              Done ✓
            </button>
          </p>
        </div>

        <div className={`step${step > 3 ? " done" : ""}`}>
          <span className="n">3</span>
          <p>
            <b>Verify it worked:</b> open your calendar —{" "}
            {next ? (
              <>
                you should see <b>⚽ {next.home_code} vs {next.away_code}</b> on{" "}
                <b>{dayFmt.format(new Date(next.kickoff_utc))}</b>. See it?{" "}
              </>
            ) : (
              <>your picked matches should be there. </>
            )}
            <button className="chip" style={{ minHeight: 36, fontSize: 13 }} onClick={() => setStep(4)}>
              I see it! ✓
            </button>
          </p>
        </div>

        <div className="step">
          <span className="n">4</span>
          <p>
            <b>That&apos;s it — you&apos;re done forever.</b>{" "}
            {next ? (
              <>
                Your first alert: <b>{next.home_code} vs {next.away_code}</b>,{" "}
                {dayFmt.format(new Date(next.kickoff_utc))} at {timeFmt.format(new Date(next.kickoff_utc))} your
                time. Lineups appear in the event an hour before kickoff. ⚽
              </>
            ) : (
              <>Lineups appear in each event an hour before kickoff; the score lives in the title during play.</>
            )}
          </p>
        </div>
      </section>

      {f1Sub?.available && (
        <section className="panel f1vote">
          <h2>🏎️ F1 is on your calendar</h2>
          <p className="sub">
            Every practice, qualifying, sprint and race — in your timezone, in this same calendar, no new setup.{" "}
            {f1Sub.hidden ? "You've hidden it for now." : "It's on."}
          </p>
          <button
            className={`big-btn f1-btn${f1Sub.hidden ? "" : " on"}`}
            style={{ width: "100%", padding: "14px 20px" }}
            onClick={toggleF1Hidden}
            disabled={f1SubBusy}
            aria-pressed={!f1Sub.hidden}
          >
            {f1Sub.hidden ? "Show F1 in my calendar 🏎️" : "Hide F1 from my calendar"}
          </button>
        </section>
      )}

      {f1 && f1Sub && !f1Sub.built && (
        <section className="panel f1vote">
          <h2>Want F1 next? 🏎️</h2>
          <p className="sub">
            Loved how easy that was? F1 could ride in this same calendar — every practice, qualifying, sprint and
            race, in your timezone, no new setup ever. <b>Not built yet</b> — one tap tells me to make it.
          </p>
          <button
            className={`big-btn f1-btn${f1.voted ? " on" : ""}`}
            style={{ width: "100%", padding: "14px 20px" }}
            onClick={voteF1}
            disabled={f1Busy}
            aria-pressed={f1.voted}
          >
            {f1.voted ? "You're in for F1 👍 · tap to undo" : "Yes — I want F1 👍"}
          </button>
          {f1Err && (
            <p className="sub" style={{ color: "var(--card-red)", marginTop: 8 }}>
              Couldn&apos;t save that — tap to try again.
            </p>
          )}
          {f1.count >= 3 && <p className="f1-tally">🏎️ {f1.count} of the crew want F1 next</p>}
        </section>
      )}

      <details className="panel help">
        <summary>📅 Calendar not showing up? Step-by-step fix</summary>
        {device === "ios" ? (
          <div>
            <p className="sub">
              On iPhone, use the <b>&ldquo;Add to Apple Calendar&rdquo;</b> button up top — one tap, reminders built in.
            </p>
            <ol>
              <li>Tap <b>Add to Apple Calendar</b> in step 1 above.</li>
              <li>When the sheet pops up, tap <b>Subscribe</b> and keep alerts on.</li>
              <li>Open the <b>Calendar</b> app → <b>Calendars</b> (bottom bar) → make sure <b>WC26</b> is ticked.</li>
            </ol>
          </div>
        ) : (
          <div>
            <p className="sub">
              Tapped &ldquo;Add my calendar&rdquo; but the matches aren&apos;t in your calendar? It&apos;s subscribed to
              your account — the app just needs to switch it on.
            </p>
            <ol>
              <li>Open the <b>Google Calendar app</b> on your phone (not the browser).</li>
              <li>Tap <b>☰</b> — the three lines, top-left corner.</li>
              <li>Scroll down. Under your account you&apos;ll see <b>WC26 — {data?.name ?? "your name"}</b>.</li>
              <li>Tap the circle next to it so it turns on (filled with colour).</li>
              <li>Go back and pull down to refresh — your matches appear.</li>
            </ol>
            <p className="help-fall">
              Still nothing? Re-tap <b>&ldquo;Add my calendar 📅&rdquo;</b> at the top and make sure you choose the{" "}
              <b>same Google account</b> that&apos;s signed in on your phone.
            </p>
          </div>
        )}
      </details>

      <section className="panel">
        <h2>Bring your crew 📣</h2>
        <p className="sub">It&apos;s better with the gang. Pull them in — one tap.</p>
        <button className="big-btn" style={{ width: "100%", padding: "14px 20px" }} onClick={shareInvite}>
          {shared ? "Link copied — paste it in the group chat! ✓" : "Share / invite a friend ⚽"}
        </button>
      </section>

      <section className="panel">
        <h2>Your personal link</h2>
        <p className="sub">Bookmark it — change picks anytime, everything re-syncs.</p>
        <p className="linkish">{typeof window !== "undefined" ? `${location.origin}/pick/${token}` : ""}</p>
        <button
          className="chip"
          onClick={() => navigator.clipboard?.writeText(`${location.origin}/pick/${token}`)}
        >
          Copy link
        </button>
      </section>

      <p style={{ fontSize: 13, textAlign: "center", opacity: 0.85 }}>
        Any other calendar app?{" "}
        <a className="linkish" style={{ color: "var(--gold)" }} href={`/api/ics/${token}?dl=1`}>
          Download your .ics
        </a>{" "}
        (schedule + reminders; live score in the title needs Google Calendar).
      </p>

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
          🎬 Hosted by <a href={FOUNDER_IG_URL} target="_blank" rel="noreferrer">@{FOUNDER_IG}</a>
        </p>
        <a className="hof-cta" href={FOUNDER_IG_URL} target="_blank" rel="noreferrer">
          📣 Post a story · tag @{FOUNDER_IG} → claim your spot
        </a>
        <p className="hof-fine">+ early access to the next tracker</p>
      </section>
    </div>
  );
}
