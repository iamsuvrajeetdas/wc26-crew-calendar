"use client";

// The crew anthem — the user's OWN audio (public/waka.mp4), maximum-autoplay:
//   1. On load: try AUDIBLE autoplay (Chrome grants it to returning visitors).
//   2. Blocked? Start MUTED immediately (allowed everywhere) — the song is
//      already running — and UNMUTE at the visitor's first touch/keypress.
// Result: sound at page-open where the browser permits, otherwise sound at
// literally the first interaction, already mid-song. 🎺/🔊 toggles; "off" is
// remembered per device and skips autoplay entirely.

import { useEffect, useRef, useState } from "react";

const TRACK = "/waka.mp4";

type Stage = "stopped" | "muted" | "audible";

export default function AmbientPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [available, setAvailable] = useState(false);
  const [stage, setStage] = useState<Stage>("stopped");
  const stageRef = useRef<Stage>("stopped");
  const setStageBoth = (s: Stage) => {
    stageRef.current = s;
    setStage(s);
  };

  const audible = async () => {
    const a = audioRef.current;
    if (!a) return;
    try {
      a.muted = false;
      if (a.paused) await a.play();
      setStageBoth("audible");
      localStorage.setItem("music", "on");
    } catch {
      /* gesture still required */
    }
  };

  const stop = () => {
    audioRef.current?.pause();
    setStageBoth("stopped");
    localStorage.setItem("music", "off");
  };

  useEffect(() => {
    let cancelled = false;
    fetch(TRACK, { method: "HEAD" })
      .then(async (r) => {
        if (cancelled || !r.ok) return;
        const a = new Audio(TRACK);
        a.loop = true;
        a.volume = 0.35;
        audioRef.current = a;
        setAvailable(true);

        if (localStorage.getItem("music") === "off") return;

        // 1) Try audible autoplay (works for returning Chrome visitors etc.)
        try {
          await a.play();
          if (!cancelled) setStageBoth("audible");
          return;
        } catch {
          /* blocked — expected on first visit */
        }

        // 2) Muted autoplay (allowed everywhere): song runs silently NOW.
        try {
          a.muted = true;
          await a.play();
          if (!cancelled) setStageBoth("muted");
        } catch {
          /* even muted blocked (rare) — stay stopped until tap */
        }

        // 3) First interaction anywhere = sound on, mid-song.
        const kick = (ev: Event) => {
          if ((ev.target as Element | null)?.closest?.(".ambience-btn")) return;
          window.removeEventListener("pointerdown", kick);
          window.removeEventListener("keydown", kick);
          void audible();
        };
        window.addEventListener("pointerdown", kick);
        window.addEventListener("keydown", kick);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      audioRef.current?.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!available) return null;

  return (
    <button
      className={`ambience-btn${stage === "audible" ? " playing" : ""}`}
      data-state={stage}
      onClick={() => (stage === "audible" ? stop() : audible())}
      aria-label={stage === "audible" ? "Pause music" : "Play music"}
      title="Crew anthem"
    >
      {stage === "audible" ? "🔊" : "🎺"}
    </button>
  );
}
