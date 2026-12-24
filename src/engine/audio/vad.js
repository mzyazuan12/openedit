// Finds where somebody is speaking (or the clip is otherwise "active") from
// band-limited short-term energy, with a threshold relative to the clip's own
// noise floor.

import { biquadCoefficients } from "./voice-dsp.js";

const US = 1_000_000;

function biquad(x, c) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i += 1) {
    const v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

// samples: mono Float32. Returns [{ start, end }] in µs from the first sample.
export function detectSpeech(samples, sampleRate, { minSpeech = 120_000, gap = 300_000, marginDb = 9 } = {}) {
  const band = biquad(biquad(samples, biquadCoefficients("highpass", 150, sampleRate)), biquadCoefficients("lowpass", 4000, sampleRate));
  const size = Math.round(sampleRate * 0.02);
  const hop = Math.round(sampleRate * 0.01);
  const levels = [];
  for (let at = 0; at + size <= band.length; at += hop) {
    let sum = 0;
    for (let i = at; i < at + size; i += 1) sum += band[i] * band[i];
    levels.push(10 * Math.log10(sum / size + 1e-12));
  }
  if (!levels.length) return [];
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const loud = sorted[Math.floor(sorted.length * 0.95)];
  const threshold = Math.max(-55, Math.min(loud - 8, Math.max(loud - 30, floor + marginDb)));
  const ranges = [];
  for (let i = 0; i < levels.length; i += 1) {
    if (levels[i] < threshold) continue;
    const start = Math.round(((i * hop) / sampleRate) * US);
    const end = Math.round(((i * hop + size) / sampleRate) * US);
    const last = ranges[ranges.length - 1];
    if (last && start - last.end <= gap) last.end = end;
    else ranges.push({ start, end });
  }
  return ranges.filter((r) => r.end - r.start >= minSpeech);
}
