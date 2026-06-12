"use client";

// Stadium anthem player, three engines (priority order):
//   youtube — the OFFICIAL Waka Waka video in a small visible "crew radio"
//             dock (legit embed: the artist gets the play). Loops.
//   file    — public/waka.mp3 if present (bring your own anthem)
//   synth   — built-in original chiptune riff (WebAudio), the offline fallback
// Browsers forbid sound before a user gesture, so playback starts at the
// visitor's FIRST tap anywhere (typing your name counts). Button toggles.

import { useEffect, useRef, useState } from "react";

const WAKA_YT_ID = "czWcyZRAMtk"; // Shakira — Waka Waka (official)

const BPM = 112;
const BEAT = 60 / BPM;
const LOOP_BEATS = 8;
const LEAD: [number, number, number][] = [
  [0, 392, 0.5], [0.5, 440, 0.5], [1, 523, 1], [2, 440, 0.5], [2.5, 392, 0.5],
  [3, 330, 1], [4, 392, 0.5], [4.5, 440, 0.5], [5, 523, 0.5], [5.5, 587, 0.5],
  [6, 659, 1.5], [7.5, 523, 0.5],
];
const BASS: [number, number, number][] = [
  [0, 131, 1], [1, 131, 1], [2, 98, 1], [3, 98, 1],
  [4, 110, 1], [5, 110, 1], [6, 87, 1], [7, 98, 1],
];

class SynthEngine {
  private ctx = new AudioContext();
  private gain: GainNode;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextLoopAt = 0;

  constructor() {
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0.16;
    this.gain.connect(this.ctx.destination);
  }
  private note(freq: number, at: number, len: number, type: OscillatorType, vol: number) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, at + len * BEAT * 0.92);
    o.connect(g).connect(this.gain);
    o.start(at);
    o.stop(at + len * BEAT);
  }
  private hat(at: number) {
    const len = 0.05;
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = 0.12;
    src.connect(g).connect(this.gain);
    src.start(at);
  }
  private scheduleLoop(at: number) {
    for (const [b, f, l] of LEAD) this.note(f, at + b * BEAT, l, "square", 0.22);
    for (const [b, f, l] of BASS) this.note(f, at + b * BEAT, l, "triangle", 0.5);
    for (let b = 0; b < LOOP_BEATS; b += 0.5) this.hat(at + b * BEAT);
  }
  async start() {
    await this.ctx.resume();
    this.nextLoopAt = Math.max(this.nextLoopAt, this.ctx.currentTime + 0.05);
    const pump = () => {
      while (this.nextLoopAt < this.ctx.currentTime + 1.5) {
        this.scheduleLoop(this.nextLoopAt);
        this.nextLoopAt += LOOP_BEATS * BEAT;
      }
    };
    pump();
    this.timer = setInterval(pump, 500);
  }
  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.ctx.suspend();
  }
}

declare global {
  interface Window {
    YT?: {
      Player: new (el: HTMLElement, opts: Record<string, unknown>) => {
        playVideo: () => void;
        pauseVideo: () => void;
      };
      PlayerState?: { PLAYING: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export default function WakaPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const synthRef = useRef<SynthEngine | null>(null);
  const ytRef = useRef<{ playVideo: () => void; pauseVideo: () => void } | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<"youtube" | "file" | "synth">("synth");
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);

  const start = async () => {
    if (playingRef.current) return;
    try {
      const m = modeRef.current;
      if (m === "youtube" && ytRef.current) ytRef.current.playVideo();
      else if (m === "file" && audioRef.current) await audioRef.current.play();
      else {
        if (!synthRef.current) synthRef.current = new SynthEngine();
        await synthRef.current.start();
      }
      playingRef.current = true;
      setPlaying(true);
      localStorage.setItem("waka", "on");
    } catch {
      /* gesture not accepted yet */
    }
  };

  const stop = async () => {
    if (modeRef.current === "youtube") ytRef.current?.pauseVideo();
    else if (modeRef.current === "file") audioRef.current?.pause();
    else await synthRef.current?.stop();
    playingRef.current = false;
    setPlaying(false);
    localStorage.setItem("waka", "off");
  };

  // Engine discovery: YouTube preferred, file next, synth always available.
  useEffect(() => {
    let cancelled = false;

    fetch("/waka.mp3", { method: "HEAD" })
      .then((r) => {
        if (cancelled) return;
        if (r.ok && (r.headers.get("content-type") ?? "").includes("audio")) {
          const a = new Audio("/waka.mp3");
          a.loop = true;
          a.volume = 0.35;
          audioRef.current = a;
          setMode((m) => (m === "youtube" ? m : "file"));
        }
      })
      .catch(() => {});

    const initPlayer = () => {
      if (cancelled || !window.YT?.Player || !ytHostRef.current || ytRef.current) return;
      try {
        ytRef.current = new window.YT.Player(ytHostRef.current, {
          videoId: WAKA_YT_ID,
          width: "208",
          height: "117",
          playerVars: {
            playsinline: 1,
            loop: 1,
            playlist: WAKA_YT_ID,
            controls: 0,
            rel: 0,
            modestbranding: 1,
          },
          events: {
            onReady: () => {
              if (!cancelled) setMode("youtube");
            },
            onError: () => {
              ytRef.current = null; // blocked/unavailable -> synth/file fallback
              if (!cancelled) setMode((m) => (m === "youtube" ? (audioRef.current ? "file" : "synth") : m));
            },
          },
        });
      } catch {
        /* iframe API hiccup -> fallback engines remain */
      }
    };

    if (window.YT?.Player) initPlayer();
    else {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        initPlayer();
      };
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const s = document.createElement("script");
        s.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(s);
      }
    }

    if (localStorage.getItem("waka") !== "off") {
      const kick = (ev: Event) => {
        if ((ev.target as Element | null)?.closest?.(".waka-btn")) return;
        window.removeEventListener("pointerdown", kick);
        window.removeEventListener("keydown", kick);
        void start();
      };
      window.addEventListener("pointerdown", kick);
      window.addEventListener("keydown", kick);
      return () => {
        cancelled = true;
        window.removeEventListener("pointerdown", kick);
        window.removeEventListener("keydown", kick);
        audioRef.current?.pause();
        synthRef.current?.stop();
        ytRef.current?.pauseVideo();
      };
    }
    return () => {
      cancelled = true;
      audioRef.current?.pause();
      synthRef.current?.stop();
      ytRef.current?.pauseVideo();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <button
        className={`waka-btn${playing ? " playing" : ""}`}
        data-engine={mode}
        onClick={() => (playing ? stop() : start())}
        aria-label={playing ? "Pause music" : "Play music"}
        title="Stadium anthem"
      >
        {playing ? "🔊" : "🎺"}
      </button>
      {/* Crew radio dock — visible while the official video plays (embed rules) */}
      <div className={`yt-dock${playing && mode === "youtube" ? " on" : ""}`} aria-hidden={!(playing && mode === "youtube")}>
        <div className="yt-label">📻 crew radio</div>
        <div ref={ytHostRef} />
      </div>
    </>
  );
}
