"use strict";
// Auto reframe maths (pure, tested): subject track → smoothed camera path →
// Openedit transform keys.
//
// Transform units (see src/engine/compositor.js): media is first fitted
// ("contain") into the canvas, then multiplied by transform.scale; the clip
// centre sits at canvas centre + (x, y) * half the canvas size, y down.
// So scale = cover/contain makes the clip cover the canvas, and x, y must stay
// within ±(displayed size − canvas size) / canvas size to keep it covered.

const { clamp } = require("./util");

function coverGeometry(src, canvas) {
  const w = Math.max(1, Number(src.width) || 1);
  const h = Math.max(1, Number(src.height) || 1);
  const cw = Math.max(1, Number(canvas.width) || 1);
  const ch = Math.max(1, Number(canvas.height) || 1);
  const contain = Math.min(cw / w, ch / h);
  const cover = Math.max(cw / w, ch / h);
  const scale = cover / contain;
  const dw = w * cover;
  const dh = h * cover;
  return { scale, dw, dh, cw, ch, xMax: Math.max(0, (dw - cw) / cw), yMax: Math.max(0, (dh - ch) / ch) };
}

// Normalised subject position (u, v in 0..1 of the source frame) → transform
// offset that puts it at the canvas centre, clamped so the clip still covers.
function subjectToOffset(u, v, geo) {
  const x = (-(u - 0.5) * geo.dw * 2) / geo.cw;
  const y = (-(v - 0.5) * geo.dh * 2) / geo.ch;
  return { x: clamp(x, -geo.xMax, geo.xMax) + 0, y: clamp(y, -geo.yMax, geo.yMax) + 0 }; // + 0: no -0
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

// Fills gaps (null) by linear interpolation; holds the ends. All-null → fallback.
function fillGaps(values, fallback = 0.5) {
  const out = values.slice();
  const known = out.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  if (!known.length) return out.map(() => fallback);
  for (let i = 0; i < out.length; i += 1) {
    if (out[i] != null) continue;
    const prev = known.filter((k) => k < i).pop();
    const next = known.find((k) => k > i);
    if (prev == null) out[i] = out[next];
    else if (next == null) out[i] = out[prev];
    else out[i] = out[prev] + ((out[next] - out[prev]) * (i - prev)) / (next - prev);
  }
  return out;
}

function medianFilter(values, radius = 2) {
  return values.map((_, i) => median(values.slice(Math.max(0, i - radius), i + radius + 1)));
}

// Zero-phase Gaussian smoothing (sigma in samples), edges handled by
// renormalising the kernel.
function gaussianSmooth(values, sigma) {
  if (sigma <= 0) return values.slice();
  const r = Math.ceil(3 * sigma);
  return values.map((_, i) => {
    let s = 0;
    let w = 0;
    for (let k = -r; k <= r; k += 1) {
      const j = i + k;
      if (j < 0 || j >= values.length) continue;
      const g = Math.exp(-0.5 * (k / sigma) ** 2);
      s += values[j] * g;
      w += g;
    }
    return s / w;
  });
}

// Ramer-Douglas-Peucker on [{ t, x, y }]: keeps the keys needed to stay
// within `tolerance` of the path.
function simplifyKeys(keys, tolerance = 0.01) {
  if (keys.length <= 2) return keys.slice();
  const keep = new Array(keys.length).fill(false);
  keep[0] = keep[keys.length - 1] = true;
  const stack = [[0, keys.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1;
    let worstErr = 0;
    for (let i = a + 1; i < b; i += 1) {
      const f = (keys[i].t - keys[a].t) / Math.max(1, keys[b].t - keys[a].t);
      const ex = keys[a].x + (keys[b].x - keys[a].x) * f - keys[i].x;
      const ey = keys[a].y + (keys[b].y - keys[a].y) * f - keys[i].y;
      const err = Math.hypot(ex, ey);
      if (err > worstErr) {
        worstErr = err;
        worst = i;
      }
    }
    if (worst >= 0 && worstErr > tolerance) {
      keep[worst] = true;
      stack.push([a, worst], [worst, b]);
    }
  }
  return keys.filter((_, i) => keep[i]);
}

// samples: [{ t (µs from clip start), u, v } | { t, u: null, v: null }]
// (u, v = subject centre, normalised to the source frame).
// smoothness: 1..3 (reference default 2) → Gaussian sigma of 0.4 s per level.
// Returns { keys: [{ t, x, y }], scale }.
function buildReframe(samples, { src, canvas, smoothness = 2, interval = 250_000, tolerance = 0.01 } = {}) {
  const geo = coverGeometry(src, canvas);
  const scale = +geo.scale.toFixed(6);
  if (!samples.length) return { keys: [{ t: 0, x: 0, y: 0 }], scale };
  let u = fillGaps(samples.map((s) => (Number.isFinite(s.u) ? s.u : null)));
  let v = fillGaps(samples.map((s) => (Number.isFinite(s.v) ? s.v : null)));
  u = medianFilter(u, 2);
  v = medianFilter(v, 2);
  const sigma = (clamp(Number(smoothness) || 2, 0, 5) * 400_000) / Math.max(1, interval);
  u = gaussianSmooth(u, sigma);
  v = gaussianSmooth(v, sigma);
  let keys = samples.map((s, i) => ({ t: Math.max(0, Math.round(s.t)), ...subjectToOffset(u[i], v[i], geo) }));
  // If the subject stays inside the frame the whole time, do not move at all.
  const xs = keys.map((k) => k.x);
  const ys = keys.map((k) => k.y);
  const range = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (range < 0.04) {
    const x = +median(xs).toFixed(4);
    const y = +median(ys).toFixed(4);
    return { keys: [{ t: 0, x, y }], scale };
  }
  keys = simplifyKeys(keys, tolerance).map((k) => ({ t: k.t, x: +k.x.toFixed(4), y: +k.y.toFixed(4) }));
  if (keys[0].t !== 0) keys[0].t = 0;
  return { keys, scale };
}

// Picks the main subject among detections in one frame.
// dets: [{ label, score, box: { x0, y0, x1, y1 } (normalised) }].
// Persons are preferred; continuity with the previous pick breaks ties.
function pickSubject(dets, prev = null) {
  const people = dets.filter((d) => d.label === "person" && d.score >= 0.4);
  const pool = people.length ? people : dets.filter((d) => d.score >= 0.7);
  if (!pool.length) return null;
  let best = null;
  let bestScore = -Infinity;
  for (const d of pool) {
    const { x0, y0, x1, y1 } = d.box;
    const area = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
    const cx = (x0 + x1) / 2;
    const near = prev ? 1 - Math.min(1, Math.hypot(cx - prev.u, (y0 + y1) / 2 - prev.cy) * 2) : 0.5;
    const centre = 1 - Math.abs(cx - 0.5);
    const score = Math.sqrt(area) * d.score + 0.35 * near + 0.1 * centre;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  const { x0, y0, x1, y1 } = best.box;
  const h = y1 - y0;
  // Aim at the upper body (where the face is) for people.
  const v = best.label === "person" ? y0 + Math.min(h, (x1 - x0) * 1.6) * 0.3 : (y0 + y1) / 2;
  return { u: (x0 + x1) / 2, v, cy: (y0 + y1) / 2, label: best.label, score: best.score };
}

module.exports = { coverGeometry, subjectToOffset, fillGaps, medianFilter, gaussianSmooth, simplifyKeys, buildReframe, pickSubject };
