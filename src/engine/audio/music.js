// Procedural music beds: short loops synthesised on demand, so the editor has
// royalty-free background music without shipping any recordings. Notes that
// ring past the end wrap to the start, so each bed loops without a seam.

import { biquadCoefficients, rng } from "./voice-dsp.js";

export const MUSIC_BEDS = [
  { id: "lofi", name: "Late Study", mood: "Lo-fi", bpm: 76, bars: 8, chords: [[53, "maj7"], [52, "min7"], [50, "min7"], [48, "maj7"]], drums: "halftime", lead: "keys", bass: "round", pad: 0.5 },
  { id: "pop", name: "Bright Side", mood: "Upbeat", bpm: 118, bars: 8, chords: [[48, "maj"], [55, "maj"], [57, "min"], [53, "maj"]], drums: "four", lead: "pluck", bass: "eighths", pad: 0.3 },
  { id: "ambient", name: "Slow Water", mood: "Calm", bpm: 60, bars: 8, chords: [[50, "add9"], [46, "maj7"], [53, "maj7"], [48, "add9"]], drums: null, lead: "bell", bass: "long", pad: 1 },
  { id: "cinematic", name: "Long Horizon", mood: "Cinematic", bpm: 90, bars: 8, chords: [[45, "min"], [41, "maj"], [48, "maj"], [43, "maj"]], drums: "toms", lead: "strings", bass: "long", pad: 0.9 },
  { id: "corporate", name: "Clean Start", mood: "Corporate", bpm: 104, bars: 8, chords: [[55, "maj"], [50, "maj"], [52, "min"], [48, "maj"]], drums: "soft", lead: "pluck", bass: "round", pad: 0.4 },
  { id: "acoustic", name: "Porch Light", mood: "Acoustic", bpm: 92, bars: 8, chords: [[48, "maj"], [52, "min"], [53, "maj"], [55, "maj"]], drums: "brush", lead: "strum", bass: "round", pad: 0 },
  { id: "trap", name: "Night Drive", mood: "Beats", bpm: 140, bars: 8, chords: [[45, "min7"], [41, "maj7"], [43, "maj"], [40, "min7"]], drums: "trap", lead: "bell", bass: "sub", pad: 0.3 },
];

const CHORDS = { maj: [0, 4, 7], min: [0, 3, 7], maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], add9: [0, 4, 7, 14] };
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

export const bedDuration = (bed) => (bed.bars * 4 * 60) / bed.bpm;

export function synthesizeBed(id, sampleRate = 44100) {
  const bed = MUSIC_BEDS.find((b) => b.id === id);
  if (!bed) throw new Error(`Unknown music bed ${id}`);
  const beat = 60 / bed.bpm;
  const length = Math.round(bedDuration(bed) * sampleRate);
  const out = [new Float32Array(length), new Float32Array(length)];
  const random = rng(17);

  const add = (start, seconds, pan, voice) => {
    const from = Math.round(start * sampleRate);
    const n = Math.round(seconds * sampleRate);
    const l = Math.cos(((pan + 1) * Math.PI) / 4);
    const r = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < n; i += 1) {
      const v = voice(i / sampleRate, i);
      const at = (from + i) % length;
      out[0][at] += v * l;
      out[1][at] += v * r;
    }
  };
  // A short fade at the end of every note avoids clicks.
  const env = (t, seconds, attack, release) => Math.min(1, t / attack) * Math.min(1, Math.max(0, (seconds - t) / release));
  const saw = (f, t) => 2 * ((f * t) % 1) - 1;

  const lowpass = (freq) => {
    const c = biquadCoefficients("lowpass", freq, sampleRate);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x) => {
      const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    };
  };

  const pluck = (start, midi, gain, pan, seconds = 1.2) => {
    // Karplus-Strong string.
    const period = Math.max(2, Math.round(sampleRate / hz(midi)));
    const line = Float32Array.from({ length: period }, () => random() * 2 - 1);
    let at = 0;
    add(start, seconds, pan, (t) => {
      const v = line[at];
      line[at] = (v + line[(at + 1) % period]) * 0.4975;
      at = (at + 1) % period;
      return v * gain * env(t, seconds, 0.002, 0.2);
    });
  };
  const sine = (start, midi, gain, pan, seconds, decay, harmonics) => {
    const f = hz(midi);
    add(start, seconds, pan, (t) => {
      let v = 0;
      for (const [k, a] of harmonics) v += Math.sin(2 * Math.PI * f * k * t) * a;
      return v * gain * Math.exp(-t * decay) * env(t, seconds, 0.005, 0.08);
    });
  };
  const pad = (start, midi, gain, pan, seconds, cutoff = 1400) => {
    const f = hz(midi);
    const filter = lowpass(cutoff);
    add(start, seconds, pan, (t) => filter(saw(f * 0.996, t) + saw(f * 1.004, t)) * 0.5 * gain * env(t, seconds, 0.35, 0.5));
  };
  const kick = (start, gain) => add(start, 0.35, 0, (t) => Math.sin(2 * Math.PI * (45 * t + (110 / 30) * (1 - Math.exp(-30 * t)))) * Math.exp(-t * 11) * gain);
  const noiseHit = (start, gain, decay, type, freq, seconds, pan = 0) => {
    const c = biquadCoefficients(type, freq, sampleRate, { q: 0.9 });
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    add(start, seconds, pan, (t) => {
      const x = random() * 2 - 1;
      const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y * Math.exp(-t * decay) * gain * env(t, seconds, 0.001, 0.02);
    });
  };
  const snare = (start, gain) => {
    noiseHit(start, gain, 16, "bandpass", 1900, 0.3);
    sine(start, 55, gain * 0.5, 0, 0.15, 25, [[1, 1]]);
  };
  const hat = (start, gain) => noiseHit(start, gain, 55, "highpass", 7000, 0.1, 0.3);

  for (let bar = 0; bar < bed.bars; bar += 1) {
    const [root, quality] = bed.chords[bar % bed.chords.length];
    const notes = CHORDS[quality].map((s) => root + s);
    const at = bar * 4 * beat;

    if (bed.pad) notes.forEach((n, i) => pad(at, n + 12, 0.07 * bed.pad, (i - 1.5) * 0.35, beat * 4.3, bed.id === "cinematic" ? 2200 : 1300));

    if (bed.bass === "long") sine(at, root - 12, 0.28, 0, beat * 4, 0.3, [[1, 1], [2, 0.25]]);
    else if (bed.bass === "sub") [0, 1.75, 2.5].forEach((b) => sine(at + b * beat, root - 12, 0.4, 0, beat * 0.9, 1.2, [[1, 1], [2, 0.12]]));
    else if (bed.bass === "eighths") for (let e = 0; e < 8; e += 1) sine(at + (e * beat) / 2, root - 12, e % 2 ? 0.17 : 0.26, 0, beat * 0.45, 4, [[1, 1], [2, 0.4], [3, 0.15]]);
    else [0, 2].forEach((b) => sine(at + b * beat, root - 12, 0.28, 0, beat * 1.7, 1.5, [[1, 1], [2, 0.3]]));

    if (bed.lead === "keys") [0, 2.5].forEach((b) => notes.forEach((n, i) => sine(at + b * beat + i * 0.012, n + 12, 0.065, (i - 1.5) * 0.25, beat * 1.6, 1.6, [[1, 1], [2, 0.3], [4, 0.08]])));
    else if (bed.lead === "pluck") for (let e = 0; e < 8; e += 1) pluck(at + (e * beat) / 2, notes[[0, 1, 2, 1, 0, 2, 1, 2][e]] + 12, 0.2, e % 2 ? 0.35 : -0.35, 0.7);
    else if (bed.lead === "bell") [0, 1.5, 3].forEach((b, i) => sine(at + b * beat, notes[(bar + i) % notes.length] + 24, 0.08, (i - 1) * 0.5, 2.4, 1.8, [[1, 1], [2.76, 0.2], [5.4, 0.07]]));
    else if (bed.lead === "strings") notes.forEach((n, i) => pad(at, n + 24, 0.035, (i - 1) * 0.5, beat * 4.2, 3000));
    else if (bed.lead === "strum") [0, 1, 1.5, 2.5, 3, 3.5].forEach((b, s) => notes.concat(notes[0] + 12).forEach((n, i) => pluck(at + b * beat + i * (s % 2 ? -0.012 : 0.012) + 0.04, n + 12, s ? 0.11 : 0.16, (i - 1.5) * 0.2)));

    const drums = bed.drums;
    if (drums === "four") {
      for (let b = 0; b < 4; b += 1) kick(at + b * beat, 0.5);
      [1, 3].forEach((b) => snare(at + b * beat, 0.22));
      for (let e = 0; e < 8; e += 1) hat(at + (e * beat) / 2, e % 2 ? 0.14 : 0.07);
    } else if (drums === "halftime") {
      [0, 1.75].forEach((b) => kick(at + b * beat, 0.45));
      snare(at + 2 * beat, 0.18);
      for (let e = 0; e < 8; e += 1) hat(at + (e * beat) / 2 + (e % 2 ? beat * 0.06 : 0), 0.07);
    } else if (drums === "soft") {
      [0, 2].forEach((b) => kick(at + b * beat, 0.35));
      [1, 3].forEach((b) => noiseHit(at + b * beat, 0.12, 30, "bandpass", 2400, 0.2));
      for (let e = 0; e < 8; e += 1) hat(at + (e * beat) / 2, 0.05);
    } else if (drums === "brush") {
      for (let b = 0; b < 4; b += 1) noiseHit(at + b * beat, b % 2 ? 0.1 : 0.05, 12, "bandpass", 3500, 0.4);
      kick(at, 0.25);
    } else if (drums === "toms") {
      [0, 1.5, 2, 3.5].forEach((b, i) => sine(at + b * beat, i % 2 ? 40 : 36, 0.3, 0, 0.6, 7, [[1, 1], [1.5, 0.3]]));
    } else if (drums === "trap") {
      [0, 1.75, 2.5].forEach((b) => kick(at + b * beat, 0.5));
      snare(at + 2 * beat, 0.25);
      for (let h = 0; h < 16; h += 1) if (bar % 4 !== 3 || h < 14) hat(at + (h * beat) / 4, h % 4 ? 0.06 : 0.1);
      if (bar % 4 === 3) for (let h = 0; h < 6; h += 1) hat(at + 3.5 * beat + (h * beat) / 12, 0.08);
    }
  }

  let peak = 0;
  for (const ch of out) for (const v of ch) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? 0.7 / peak : 1;
  for (const ch of out) for (let i = 0; i < ch.length; i += 1) ch[i] *= scale;
  return { channels: out, sampleRate, duration: Math.round((length / sampleRate) * 1e6) };
}
