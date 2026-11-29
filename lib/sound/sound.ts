import type { LinkClass } from "../classify/classify";

/**
 * Original, synthesized sound design (no samples, nothing licensed): every voice is built from Web Audio
 * oscillators and filtered noise at runtime. Nothing here runs until `play` is called, and the app calls `play`
 * only after the person has turned sound on. No AudioContext exists before that first call.
 */
export type Cue = LinkClass | "open" | "done" | "resurrect";

type Voice = { freqs: number[]; type: OscillatorType; dur: number; gain: number; noise?: boolean; glide?: number };

/** Pitch/shape table, kept pure so it can be unit-tested. Frequencies in Hz. */
export const VOICES: Record<Cue, Voice> = {
  living: { freqs: [1318.5, 1975.5], type: "sine", dur: 0.35, gain: 0.05 }, // lantern chime
  tombstone: { freqs: [98, 146.8, 196], type: "triangle", dur: 1.6, gain: 0.09 }, // distant bell toll
  ghost: { freqs: [660], type: "sine", dur: 0.9, gain: 0.05, glide: 330 }, // falling wail
  drifted: { freqs: [440, 466.2], type: "sine", dur: 0.6, gain: 0.04 }, // beating, out of tune
  zombie: { freqs: [73.4, 77.8], type: "sawtooth", dur: 0.7, gain: 0.05 }, // low growl
  restless: { freqs: [523.3], type: "triangle", dur: 0.25, gain: 0.03 },
  sealed: { freqs: [220], type: "square", dur: 0.12, gain: 0.02 },
  open: { freqs: [196, 293.7], type: "sine", dur: 1.2, gain: 0.05, noise: true }, // gate creak + wind
  done: { freqs: [130.8, 196, 261.6], type: "triangle", dur: 2.2, gain: 0.07 }, // closing bell
  resurrect: { freqs: [523.3, 659.3, 784, 1046.5], type: "sine", dur: 0.9, gain: 0.05 }, // rising arpeggio
};

/** Throttle so a burst of 300 results never becomes a wall of noise. */
export function shouldPlay(last: number, now: number, minGapMs = 140): boolean {
  return now - last >= minGapMs;
}

let ctx: AudioContext | null = null;
let lastAt = 0;

/** The shared context, created on first use. Null when the browser has none or refuses to make one. */
function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx ??= new Ctor();
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function noiseBurst(a: AudioContext, into: AudioNode, start: number, dur: number): void {
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const band = a.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 500;
  band.Q.value = 0.7;
  src.connect(band).connect(into);
  src.start(start);
}

function voice(a: AudioContext, cue: Cue): void {
  const v = VOICES[cue];
  const t0 = a.currentTime + 0.01;
  const master = a.createGain();
  master.gain.setValueAtTime(0, t0);
  master.gain.linearRampToValueAtTime(v.gain, t0 + 0.02);
  master.gain.exponentialRampToValueAtTime(0.0001, t0 + v.dur);
  const lowpass = a.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = cue === "zombie" ? 600 : 4200;
  master.connect(lowpass).connect(a.destination);
  const arpeggio = cue === "resurrect";
  v.freqs.forEach((f, i) => {
    const osc = a.createOscillator();
    osc.type = v.type;
    const start = arpeggio ? t0 + i * 0.09 : t0;
    osc.frequency.setValueAtTime(f, start);
    if (v.glide) osc.frequency.exponentialRampToValueAtTime(v.glide, start + v.dur);
    osc.connect(master);
    osc.start(start);
    osc.stop(t0 + v.dur + 0.05);
  });
  if (v.noise) noiseBurst(a, master, t0, v.dur);
}

/** Play one cue. A burst inside the throttle gap is dropped unless `force`. Never throws. */
export function play(cue: Cue, opts: { force?: boolean } = {}): void {
  try {
    const now = performance.now();
    if (!opts.force && !shouldPlay(lastAt, now)) return;
    lastAt = now;
    const a = context();
    if (a) voice(a, cue);
  } catch {
    // sound is decoration: a browser that refuses it must not break a scan
  }
}
