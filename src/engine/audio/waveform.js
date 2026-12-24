// Numbers for drawing a clip's waveform: one bar height per column, following
// trim, speed, curve, reverse, volume keyframes and fades.

import { US } from "../project.js";
import { sourceTimeAt } from "../resolve.js";
import { segmentGain } from "./gain.js";

// waveform: { peaks (0..1), peaksPerSecond } of the source file.
// Returns Float32Array(columns) of heights 0..1.
export function waveformColumns(segment, waveform, columns) {
  const out = new Float32Array(Math.max(0, columns));
  if (!waveform?.peaks?.length || !columns) return out;
  const { peaks, peaksPerSecond } = waveform;
  const local = { ...segment, start: 0 };
  const index = (t) => Math.floor((sourceTimeAt(local, t) / US) * peaksPerSecond);
  for (let x = 0; x < columns; x += 1) {
    const from = Math.round((x / columns) * segment.duration);
    const to = Math.round(((x + 1) / columns) * segment.duration);
    let a = index(from);
    let b = index(Math.max(from, to - 1));
    if (a > b) [a, b] = [b, a];
    let peak = 0;
    for (let i = Math.max(0, a); i <= Math.min(peaks.length - 1, b); i += 1) peak = Math.max(peak, peaks[i]);
    out[x] = Math.min(1, peak * segmentGain(segment, (from + to) / 2));
  }
  return out;
}
