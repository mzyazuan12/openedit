// Renders one clip's audio to stereo samples: source mapping (speed, curve,
// reverse, override file), time stretch, processing chain, volume and fades.

import { US } from "../project.js";
import { sourceTimeAt } from "../resolve.js";
import { applyKeyframes } from "../keyframes.js";
import { resample, timeStretch } from "./stretch.js";
import { processOffline } from "./voice-dsp.js";
import { chainSpec } from "./voice-presets.js";
import { segmentGain } from "./gain.js";

const STEP = 256;

const reversed = (x) => Float32Array.from(x).reverse();

// Output sample → input sample position for a clip, non-decreasing. When the
// clip is reversed the caller reverses the source and positions are mirrored.
export function timeMap(segment, sampleRate, sourceLength, offsetUs = 0) {
  const speed = segment.speed || 1;
  const toSamples = (us) => ((us - offsetUs) / US) * sampleRate;
  const mirror = (pos) => (segment.reverse ? sourceLength - 1 - pos : pos);
  if (!(segment.speedCurve?.length >= 2)) {
    if (!segment.reverse) {
      const start = toSamples(segment.sourceStart);
      return (i) => start + i * speed;
    }
    const end = sourceLength - 1 - (toSamples(segment.sourceStart + segment.duration * speed) - 1);
    return (i) => end + i * speed;
  }
  // Speed curves: sample sourceTimeAt and interpolate.
  const local = { ...segment, start: 0 };
  const count = Math.ceil(((segment.duration / US) * sampleRate) / STEP) + 2;
  const table = new Float64Array(count);
  for (let k = 0; k < count; k += 1) {
    table[k] = mirror(toSamples(sourceTimeAt(local, Math.round(((k * STEP) / sampleRate) * US))));
    if (k && table[k] < table[k - 1]) table[k] = table[k - 1];
  }
  return (i) => {
    const x = Math.max(0, i) / STEP;
    const k = Math.min(count - 2, Math.floor(x));
    return table[k] + (table[k + 1] - table[k]) * Math.min(1, x - k);
  };
}

// source: [left, right] of the whole file at `sampleRate`. Returns the clip
// from its start up to `upTo` µs (default: its end) as [left, right].
export function renderClip(source, segment, { sampleRate, offsetUs = 0, upTo = segment.duration, gain = 1 } = {}) {
  const length = Math.max(0, Math.round((Math.min(upTo, segment.duration) / US) * sampleRate));
  if (!length) return [new Float32Array(0), new Float32Array(0)];
  let input = [source[0], source[1] || source[0]];
  if (segment.reverse) input = input.map(reversed);
  const map = timeMap(segment, sampleRate, input[0].length, offsetUs);
  const speed = segment.speed || 1;
  const straight = !(segment.speedCurve?.length >= 2) && Math.abs(speed - 1) < 1e-6;
  const keep = segment.keepPitch !== false && !straight;
  let [left, right] = keep ? timeStretch(input, map, length, sampleRate) : resample(input, map, length);

  const spec = chainSpec(segment);
  if (spec.length) {
    const animated = Object.keys(segment.keyframes || {}).some((key) => key.startsWith("voiceEffect.") || key === "pitch");
    const specAt = animated ? (i) => chainSpec(applyKeyframes(segment, Math.round((i / sampleRate) * US))) : null;
    [left, right] = processOffline(left, right, sampleRate, spec, specAt);
  }

  const block = 64;
  let from = segmentGain(segment, 0) * gain;
  for (let i = 0; i < length; i += block) {
    const n = Math.min(block, length - i);
    const to = segmentGain(segment, Math.round(((i + n) / sampleRate) * US)) * gain;
    for (let k = 0; k < n; k += 1) {
      const g = from + ((to - from) * k) / n;
      left[i + k] *= g;
      right[i + k] *= g;
    }
    from = to;
  }
  return [left, right];
}
