"use client";

// "Stadium at dusk" — slow ambient bed, not a tune: warm sine-pad chords
// (8s each, long crossfades) over a faint filtered-noise crowd murmur.
// Engines: file (public/waka.mp3 if present) > ambient synth. Starts at the
// visitor's first tap (browser autoplay policy); button toggles; remembered.

import { useEffect, useRef, useState } from "react";

const CHORD_SECONDS = 8;
// Cmaj7 → Am7 → Fmaj7 → G6 — gentle, unresolved, loopable forever.
const CHORDS: number[][] = [
  [130.81, 196.0, 246.94, 329.63],
  [110.0, 164.81, 196.0, 261.63],
  [87.31, 130.81, 220.0, 329.63],
  [98.0, 146.83, 246.94, 293.66],
];

class AmbientEngine {
  private ctx = new AudioContext();
  private master: GainNode;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextChordAt = 0;
  private chordIdx = 0;
  private crowd: AudioBufferSourceNode | null = null;

  constructor() {
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.07; // background, not foreground
    this.master.connect(this.ctx.destination);
  }

  private pad(freq: number, at: number, dur: number) {
    for (const detune of [-3, 3]) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      o.detune.value = detune;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.5, at + 2.2); // slow bloom
      g.gain.setValueAtTime(0.5, at + dur - 2.8);
      g.gain.linearRampToValueAtTime(0, at + dur); // slow exhale
      o.connect(g).connect(this.master);
      o.start(at);
      o.stop(at + dur + 0.1);
    }
  }

  private startCrowd() {
    const seconds = 4;
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * seconds, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      // brown-ish noise: integrate white, gently
      last = (last + (Math.random() * 2 - 1) * 0.02) * 0.998;
      d[i] = last * 3;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 420;
    const g = this.ctx.createGain();
    g.gain.value = 0.35;
    // slow breathing on the murmur
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.05;
    lfoGain.gain.value = 0.12;
    lfo.connect(lfoGain).connect(g.gain);
    src.connect(lp).connect(g).connect(this.master);
    src.start();
    lfo.start();
    this.crowd = src;
  }

  async start() {
    await this.ctx.resume();
    if (!this.crowd) this.startCrowd();
    this.nextChordAt = Math.max(this.nextChordAt, this.ctx.currentTime + 0.1);
    const pump = () => {
      while (this.nextChordAt < this.ctx.currentTime + CHORD_SECONDS * 1.5) {
        const chord = CHORDS[this.chordIdx % CHORDS.length];
        for (const f of chord) this.pad(f, this.nextChordAt, CHORD_SECONDS + 2.5); // overlap = crossfade
        this.chordIdx++;
        this.nextChordAt += CHORD_SECONDS;
      }
    };
    pump();
    this.timer = setInterval(pump, 1000);
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.ctx.suspend();
  }
}

export default function AmbientPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const engineRef = useRef<AmbientEngine | null>(null);
  const [mode, setMode] = useState<"file" | "ambient">("ambient");
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);

  const start = async () => {
    if (playingRef.current) return;
    try {
      if (modeRef.current === "file" && audioRef.current) await audioRef.current.play();
      else {
        if (!engineRef.current) engineRef.current = new AmbientEngine();
        await engineRef.current.start();
      }
      playingRef.current = true;
      setPlaying(true);
      localStorage.setItem("ambience", "on");
    } catch {
      /* gesture not accepted yet */
    }
  };

  const stop = async () => {
    if (modeRef.current === "file") audioRef.current?.pause();
    else await engineRef.current?.stop();
    playingRef.current = false;
    setPlaying(false);
    localStorage.setItem("ambience", "off");
  };

  useEffect(() => {
    let cancelled = false;
    fetch("/waka.mp3", { method: "HEAD" })
      .then((r) => {
        if (cancelled) return;
        if (r.ok && (r.headers.get("content-type") ?? "").includes("audio")) {
          const a = new Audio("/waka.mp3");
          a.loop = true;
          a.volume = 0.3;
          audioRef.current = a;
          setMode("file");
        }
      })
      .catch(() => {});

    if (localStorage.getItem("ambience") !== "off") {
      const kick = (ev: Event) => {
        if ((ev.target as Element | null)?.closest?.(".ambience-btn")) return;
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
        engineRef.current?.stop();
      };
    }
    return () => {
      cancelled = true;
      audioRef.current?.pause();
      engineRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <button
      className={`ambience-btn${playing ? " playing" : ""}`}
      data-engine={mode}
      onClick={() => (playing ? stop() : start())}
      aria-label={playing ? "Pause ambience" : "Play ambience"}
      title="Stadium ambience"
    >
      {playing ? "🔊" : "🎧"}
    </button>
  );
}
