// Turns tracker results (in source time and source coordinates) into keyframes:
// an element following an object, a clip holding an object still, or a mask
// staying on it.

import { US } from "../project.js";
import { sourceTimeAt } from "../resolve.js";
import { applyKeyframes } from "../keyframes.js";
import { clipGeometry, sourceToCanvas, canvasToTransform } from "./geometry.js";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Tracker results → samples keyed by source time, with positions as 0..1 of
// the frame.
export function toSourceSamples(results, { width, height, fps, startUs }) {
  return results.map((r) => ({ time: startUs + Math.round((r.index / fps) * US), u: r.cx / width, v: r.cy / height, w: r.w / width, h: r.h / height, lost: r.lost }));
}

function sampleAt(samples, time) {
  if (time <= samples[0].time) return samples[0];
  const last = samples[samples.length - 1];
  if (time >= last.time) return last;
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].time <= time) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const f = (time - a.time) / (b.time - a.time || 1);
  const mix = (key) => a[key] + (b[key] - a[key]) * f;
  return { time, u: mix("u"), v: mix("v"), w: mix("w"), h: mix("h") };
}

// The clip's own local times that were tracked (only those the samples cover),
// with the object at each, following speed, curve and reverse.
export function objectTimeline(clip, samples, fps = 30) {
  const out = [];
  if (!samples.length) return out;
  const from = samples[0].time;
  const to = samples[samples.length - 1].time;
  const slack = US / 10;
  const step = US / fps;
  const local = { ...clip, start: 0 };
  for (let t = 0; ; t += step) {
    const at = Math.round(Math.min(t, clip.duration));
    const source = sourceTimeAt(local, at);
    if (source >= from - slack && source <= to + slack) out.push({ local: at, ...sampleAt(samples, source), time: clip.start + at });
    if (at >= clip.duration) break;
  }
  return out;
}

// Drops keys that straight-line interpolation already reproduces.
export function simplifyKeys(keys, tolerance) {
  if (keys.length <= 2) return keys;
  const distance = (a, b, p) => {
    const f = (p.t - a.t) / (b.t - a.t || 1);
    const va = [].concat(a.v);
    const vb = [].concat(b.v);
    return Math.max(...[].concat(p.v).map((v, i) => Math.abs(v - (va[i] + (vb[i] - va[i]) * f))));
  };
  const keep = new Set([0, keys.length - 1]);
  const stack = [[0, keys.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    let worst = tolerance;
    let at = -1;
    for (let k = i + 1; k < j; k += 1) {
      const d = distance(keys[i], keys[j], keys[k]);
      if (d > worst) {
        worst = d;
        at = k;
      }
    }
    if (at > 0) {
      keep.add(at);
      stack.push([i, at], [at, j]);
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => keys[i]);
}

const key = (t, v) => ({ t: Math.round(t), v, ease: "linear" });

function objectOnCanvas(canvas, clip, material, point) {
  const geometry = clipGeometry(canvas, clip, material, point.local);
  const centre = sourceToCanvas(geometry, point.u, point.v);
  const size = Math.sqrt(Math.abs((point.w / geometry.crop.w) * geometry.width * (point.h / geometry.crop.h) * geometry.height));
  return { ...centre, size, geometry };
}

// "Motion tracking": `follower` (text, sticker, overlay) keeps its offset from
// the object, which is where it was at `anchor` (timeline µs).
//   scale: resize with the object; distance: the offset grows with it too.
export function followKeys({ canvas, follower, clip, material, samples, anchor, fps = 30, scale = true, distance = true }) {
  const points = objectTimeline(clip, samples, fps)
    .filter((p) => p.time >= follower.start && p.time <= follower.start + follower.duration)
    .map((p) => ({ time: p.time, ...objectOnCanvas(canvas, clip, material, p) }));
  if (!points.length) return null;
  const reference = points.reduce((best, p) => (Math.abs(p.time - anchor) < Math.abs(best.time - anchor) ? p : best));
  const own = applyKeyframes(follower, clamp(reference.time - follower.start, 0, follower.duration)).transform || {};
  const ownX = canvas.width / 2 + (own.x || 0) * (canvas.width / 2);
  const ownY = canvas.height / 2 + (own.y || 0) * (canvas.height / 2);
  const x = [];
  const y = [];
  const size = [];
  for (const p of points) {
    const grow = p.size / (reference.size || 1);
    const t = p.time - follower.start;
    const spot = canvasToTransform(canvas, p.x + (ownX - reference.x) * (distance ? grow : 1), p.y + (ownY - reference.y) * (distance ? grow : 1));
    x.push(key(t, spot.x));
    y.push(key(t, spot.y));
    size.push(key(t, (own.scale ?? 1) * grow));
  }
  const keys = { "transform.x": simplifyKeys(x, 0.0015), "transform.y": simplifyKeys(y, 0.0025) };
  if (scale) keys["transform.scale"] = simplifyKeys(size, 0.01);
  return keys;
}

// "Camera tracking": move (and resize) the clip so the object stays where it
// was at `anchor`, or at the canvas centre.
export function holdKeys({ canvas, clip, material, samples, anchor, fps = 30, lockSize = false, fit = true, centre = false }) {
  const points = objectTimeline(clip, samples, fps).map((p) => ({ ...p, ...objectOnCanvas(canvas, clip, material, p) }));
  if (!points.length) return null;
  const reference = points.reduce((best, p) => (Math.abs(p.time - anchor) < Math.abs(best.time - anchor) ? p : best));
  const target = centre ? { x: canvas.width / 2, y: canvas.height / 2 } : { x: reference.x, y: reference.y };
  const moves = points.map((p) => {
    const k = lockSize ? clamp(reference.size / (p.size || 1), 0.25, 4) : 1;
    // Offset of the object from the clip centre, at that size.
    return { ...p, k, ox: (p.x - p.geometry.cx) * k, oy: (p.y - p.geometry.cy) * k };
  });
  // "Fit to canvas": one constant zoom large enough that no edge shows.
  let zoom = 1;
  if (fit) {
    for (const m of moves) {
      const halfW = (m.geometry.width * m.k) / 2;
      const halfH = (m.geometry.height * m.k) / 2;
      const need = (space, reach) => (reach > 1 ? space / reach : 3);
      zoom = Math.max(zoom, need(target.x, halfW + m.ox), need(canvas.width - target.x, halfW - m.ox), need(target.y, halfH + m.oy), need(canvas.height - target.y, halfH - m.oy));
    }
    zoom = Math.min(3, zoom);
  }
  const x = [];
  const y = [];
  const size = [];
  for (const m of moves) {
    const z = m.k * zoom;
    const spot = canvasToTransform(canvas, target.x - m.ox * zoom, target.y - m.oy * zoom);
    x.push(key(m.local, spot.x));
    y.push(key(m.local, spot.y));
    size.push(key(m.local, m.geometry.scale * z));
  }
  const keys = { "transform.x": simplifyKeys(x, 0.0015), "transform.y": simplifyKeys(y, 0.0025) };
  if (lockSize || zoom !== 1) keys["transform.scale"] = simplifyKeys(size, 0.005);
  return keys;
}

// Mask tracking: the mask's centre (and size) stay on the object. Mask values
// are fractions of the cropped clip.
export function maskKeys({ clip, samples, anchor, fps = 30, scale = true }) {
  const points = objectTimeline(clip, samples, fps);
  if (!points.length || !clip.mask) return null;
  const reference = points.reduce((best, p) => (Math.abs(p.time - anchor) < Math.abs(best.time - anchor) ? p : best));
  const mask = applyKeyframes(clip, reference.local).mask;
  const crop = clip.crop || { x: 0, y: 0, w: 1, h: 1 };
  const inClip = (p) => [(p.u - crop.x) / crop.w, (p.v - crop.y) / crop.h];
  const [u0, v0] = inClip(reference);
  const offset = [(mask.center?.[0] ?? 0.5) - u0, (mask.center?.[1] ?? 0.5) - v0];
  const centre = [];
  const size = [];
  for (const p of points) {
    const grow = scale ? Math.sqrt((p.w * p.h) / (reference.w * reference.h || 1)) : 1;
    const [u, v] = inClip(p);
    centre.push(key(p.local, [u + offset[0] * grow, v + offset[1] * grow]));
    size.push(key(p.local, (mask.size || [0.5, 0.5]).map((s) => s * grow)));
  }
  const keys = { "mask.center": simplifyKeys(centre, 0.002) };
  if (scale) keys["mask.size"] = simplifyKeys(size, 0.005);
  return keys;
}
