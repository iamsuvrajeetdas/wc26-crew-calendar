"use client";

// Done page — the conversion-critical handoff (Design F5/F6/F7/F10/F11/F15):
// progress state, add-calendar CTA, device-forked notification walkthrough
// with persisted step, webview escape hatch, verify-with-real-next-pick,
// first-alert expectation line, ICS footer.

import { use, useEffect, useMemo, useState } from "react";
import AmbientPlayer from "@/components/AmbientPlayer";
import PitchRun from "@/components/PitchRun";

type Device = "google-app" | "ios" | "android";

interface DoneData {
  name: string;
  calendarReady: boolean;
  calendarId: string | null;
  nextPick: { home_code: string; away_code: string; kickoff_utc: string } | null;
  counts: { picks: number; follows: number };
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
  const [device, setDevice] = useState<Device>("google-app");
  const [webview, setWebview] = useState(false);
  const [step, setStep] = useState(1);

  useEffect(() => {
    setDevice((localStorage.getItem("wc26_device") as Device) ?? detectDevice());
    setWebview(inWebview());
    setStep(Number(localStorage.getItem("wc26_step") ?? 1));
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = () =>
      fetch(`/api/done?token=${token}`)
        .then((r) => r.json())
        .then((d: DoneData) => {
          if (stopped) return;
          setData(d);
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

  const cidLink = useMemo(() => {
    if (!data?.calendarId) return null;
    return `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(data.calendarId)}`;
  }, [data]);

  const next = data?.nextPick;

  return (
    <div className="shell">
      <AmbientPlayer />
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
            {data?.calendarReady && cidLink ? (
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
              "First visit calendar.google.com/calendar/syncselect in your browser and tick the WC26 calendar (iPhones hide new calendars until you do). Then in Google Calendar settings, set its notification to “At time of event”. Apple Calendar alone won't show alerts for it."}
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
        Not on Google Calendar?{" "}
        <a className="linkish" style={{ color: "var(--gold)" }} href={`/api/ics/${token}`}>
          Download your .ics
        </a>{" "}
        (no live updates — schedule only).
      </p>
    </div>
  );
}
