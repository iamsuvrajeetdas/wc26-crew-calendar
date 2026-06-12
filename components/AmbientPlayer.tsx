"use client";

// The crew anthem — the user's OWN audio file (public/waka.mp4), nothing else.
// No synth, no fallback tune. Loops. Starts at the visitor's first tap
// (browsers forbid sound before a gesture); the 🎺/🔊 button pauses/resumes
// and the choice is remembered per device. Button hides if the file is gone.

import { useEffect, useRef, useState } from "react";

const TRACK = "/waka.mp4";

export default function AmbientPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [available, setAvailable] = useState(false);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);

  const start = async () => {
    const a = audioRef.current;
    if (!a || playingRef.current) return;
    try {
      await a.play();
      playingRef.current = true;
      setPlaying(true);
      localStorage.setItem("music", "on");
    } catch {
      /* gesture not accepted yet */
    }
  };

  const stop = () => {
    audioRef.current?.pause();
    playingRef.current = false;
    setPlaying(false);
    localStorage.setItem("music", "off");
  };

  useEffect(() => {
    let cancelled = false;
    fetch(TRACK, { method: "HEAD" })
      .then((r) => {
        if (cancelled || !r.ok) return;
        const a = new Audio(TRACK);
        a.loop = true;
        a.volume = 0.35;
        audioRef.current = a;
        setAvailable(true);

        if (localStorage.getItem("music") !== "off") {
          const kick = (ev: Event) => {
            if ((ev.target as Element | null)?.closest?.(".ambience-btn")) return;
            window.removeEventListener("pointerdown", kick);
            window.removeEventListener("keydown", kick);
            void start();
          };
          window.addEventListener("pointerdown", kick);
          window.addEventListener("keydown", kick);
        }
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
      className={`ambience-btn${playing ? " playing" : ""}`}
      data-engine="file"
      onClick={() => (playing ? stop() : start())}
      aria-label={playing ? "Pause music" : "Play music"}
      title="Crew anthem"
    >
      {playing ? "🔊" : "🎺"}
    </button>
  );
}
