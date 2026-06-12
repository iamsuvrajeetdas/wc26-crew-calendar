"use client";

// Stadium anthem player, two engines:
//   file  — public/waka.mp3 if present (bring your own anthem)
//   synth — built-in ORIGINAL chiptune stadium riff (WebAudio, no file, no ©)
// Browsers forbid sound before a user gesture, so playback starts at the
// visitor's FIRST tap anywhere (typing your name counts). Remembered per
// device; the button toggles.

import { useEffect, useRef, useState } from "react";

const BPM = 112;
const BEAT = 60 / BPM;
const LOOP_BEATS = 8;

// Original festive riff (no borrowed melodies): lead + bass, [beat, freq, len]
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
  private ctx: AudioContext;
  private gain: GainNode;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextLoopAt = 0;

  constructor() {
    this.ctx = new AudioContext();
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

export default function WakaPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const synthRef = useRef<SynthEngine | null>(null);
  const [mode, setMode] = useState<"file" | "synth">("synth");
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);

  const start = async () => {
    if (playingRef.current) return;
    try {
      if (mode === "file" && audioRef.current) await audioRef.current.play();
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
    if (mode === "file") audioRef.current?.pause();
    else await synthRef.current?.stop();
    playingRef.current = false;
    setPlaying(false);
    localStorage.setItem("waka", "off");
  };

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
          setMode("file");
        }
      })
      .catch(() => {});

    if (localStorage.getItem("waka") !== "off") {
      // First tap anywhere starts the anthem — but taps ON the button belong
      // to the button (otherwise one tap would start-then-stop).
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
      };
    }
    return () => {
      cancelled = true;
      audioRef.current?.pause();
      synthRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <button
      className={`waka-btn${playing ? " playing" : ""}`}
      onClick={() => (playing ? stop() : start())}
      aria-label={playing ? "Pause music" : "Play music"}
      title="Stadium anthem"
    >
      {playing ? "🔊" : "🎺"}
    </button>
  );
}
