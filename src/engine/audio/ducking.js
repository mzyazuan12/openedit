// Auto ducking: lower one clip (music) while speech plays, by writing volume
// keyframes onto it. The values it replaced are kept so it can be undone.

import { US, segmentEnd } from "../project.js";
import { valueAt } from "../keyframes.js";
import { sourceTimeAt } from "../resolve.js";
import { dbToGain } from "./dsp.js";

// Speech found in a clip's source (µs of source time) → timeline ranges.
export function sourceRangesToTimeline(segment, ranges) {
  const out = [];
  const steps = Math.max(2, Math.ceil(segment.duration / 20_000));
  const local = { ...segment, start: 0 };
  let open = null;
  for (let i = 0; i <= steps; i += 1) {
    const t = Math.min(segment.duration, Math.round((segment.duration * i) / steps));
    const source = sourceTimeAt(local, t);
    const inside = ranges.some((r) => source >= r.start && source < r.end);
    if (inside && open == null) open = t;
    if (open != null && (!inside || i === steps)) {
      out.push({ start: segment.start + open, end: segment.start + t });
      open = null;
    }
  }
  return out;
}

export function mergeRanges(ranges, gap = 0) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range.start - last.end <= gap) last.end = Math.max(last.end, range.end);
    else out.push({ ...range });
  }
  return out;
}

// Volume keyframes ({ t, v, ease }, t local to the clip) that dip by
// `amountDb` over `ranges` (timeline µs). Returns null when nothing overlaps.
export function planDucking(segment, ranges, { amountDb = -12, attack = 0.25 * US, release = 0.6 * US } = {}) {
  const local = mergeRanges(
    ranges.filter((r) => r.end > segment.start - release && r.start < segmentEnd(segment) + attack).map((r) => ({ start: r.start - segment.start, end: r.end - segment.start })),
    attack + release
  );
  if (!local.length) return null;
  const duck = dbToGain(amountDb);
  const envelope = (t) => {
    let depth = 0;
    for (const r of local) {
      if (t >= r.start && t <= r.end) depth = 1;
      else if (t < r.start && t > r.start - attack) depth = Math.max(depth, 1 - (r.start - t) / attack);
      else if (t > r.end && t < r.end + release) depth = Math.max(depth, 1 - (t - r.end) / release);
    }
    return 1 - depth * (1 - duck);
  };
  const baseKeys = segment.keyframes?.volume;
  const base = (t) => (baseKeys?.length ? valueAt(baseKeys, t) : segment.volume ?? 1);
  const times = new Set([0, segment.duration]);
  for (const r of local) for (const t of [r.start - attack, r.start, r.end, r.end + release]) times.add(t);
  for (const key of baseKeys || []) times.add(key.t);
  return [...times]
    .filter((t) => t >= 0 && t <= segment.duration)
    .sort((a, b) => a - b)
    .map((t) => ({ t: Math.round(t), v: base(t) * envelope(t), ease: "linear" }));
}

// Patch that applies ducking, remembering what was there before.
export function duckPatch(segment, ranges, options) {
  const original = segment.ducking?.original ?? { volume: segment.keyframes?.volume || null };
  const clean = { ...segment, keyframes: restoreKeys(segment.keyframes, original) };
  const keys = planDucking(clean, ranges, options);
  if (!keys) return null;
  return { keyframes: { ...clean.keyframes, volume: keys }, ducking: { amountDb: options?.amountDb ?? -12, original } };
}

function restoreKeys(keyframes, original) {
  const map = { ...(keyframes || {}) };
  // An empty list, not a missing one: clip patches merge the keyframe map.
  map.volume = original.volume || [];
  return map;
}

export function unduckPatch(segment) {
  if (!segment.ducking) return null;
  return { keyframes: restoreKeys(segment.keyframes, segment.ducking.original), ducking: null };
}
