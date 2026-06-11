"use client";

// Background anthem player. Mobile browsers block autoplay-with-sound, so the
// track starts on the FIRST user gesture (any tap) unless the user turned it
// off before (localStorage). Hides itself if /waka.mp3 isn't there — drop the
// file into public/ (private friend group; bring your own Shakira).

import { useEffect, useRef, useState } from "react";

export default function WakaPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [available, setAvailable] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/waka.mp3", { method: "HEAD" }).then((r) => {
      if (cancelled || !r.ok) return;
      setAvailable(true);
      const audio = new Audio("/waka.mp3");
      audio.loop = true;
      audio.volume = 0.35;
      audioRef.current = audio;

      if (localStorage.getItem("waka") !== "off") {
        const kick = () => {
          audio.play().then(() => setPlaying(true)).catch(() => {});
          window.removeEventListener("pointerdown", kick);
        };
        window.addEventListener("pointerdown", kick, { once: true });
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
      audioRef.current?.pause();
    };
  }, []);

  if (!available) return null;

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
      localStorage.setItem("waka", "off");
      setPlaying(false);
    } else {
      a.play().then(() => {
        localStorage.setItem("waka", "on");
        setPlaying(true);
      }).catch(() => {});
    }
  };

  return (
    <button
      className={`waka-btn${playing ? " playing" : ""}`}
      onClick={toggle}
      aria-label={playing ? "Pause music" : "Play music"}
      title="Waka Waka"
    >
      {playing ? "🔊" : "🎵"}
    </button>
  );
}
