// Small pure DSP helpers shared by the preview graph, the exporter and tests.
// Everything here runs in plain JS (no Web Audio) so it is unit-testable.

import { clamp, semitonesToRatio, biquadCoefficients, rng } from "./voice-dsp.js";

export { clamp, semitonesToRatio, biquadCoefficients, rng };

export const VOLUME_MIN_DB = -60;
export const VOLUME_MAX_DB = 20;

// Volume in dB ⇄ linear gain. -60 dB and below is silence (the slider's "-inf").
export function dbToGain(db) {
  if (!Number.isFinite(db) || db <= VOLUME_MIN_DB) return 0;
  return Math.pow(10, Math.min(db, VOLUME_MAX_DB) / 20);
}
export function gainToDb(gain) {
  if (!(gain > 0.001)) return VOLUME_MIN_DB;
  return clamp(20 * Math.log10(gain), VOLUME_MIN_DB, VOLUME_MAX_DB);
}
// Unbounded versions used by meters and analysis.
export const toDb = (linear, floor = -120) => (linear > 1e-6 ? Math.max(floor, 20 * Math.log10(linear)) : floor);
export const fromDb = (db) => Math.pow(10, db / 20);

export const ratioToSemitones = (ratio) => 12 * Math.log2(ratio);

// Root-mean-square and absolute peak of a block.
export function levelOf(block) {
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < block.length; i += 1) {
    const v = block[i];
    sum += v * v;
    const a = v < 0 ? -v : v;
    if (a > peak) peak = a;
  }
  return { peak, rms: block.length ? Math.sqrt(sum / block.length) : 0 };
}

// Dominant frequency of a signal by counting rising zero crossings (tests, tuners).
export function estimateFrequency(x, rate) {
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = 1; i < x.length; i += 1) {
    if (x[i - 1] < 0 && x[i] >= 0) {
      const t = i - 1 + -x[i - 1] / (x[i] - x[i - 1]);
      if (first < 0) first = t;
      last = t;
      count += 1;
    }
  }
  return count > 1 ? ((count - 1) * rate) / (last - first) : 0;
}
