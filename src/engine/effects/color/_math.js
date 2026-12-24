// Pure colour maths shared by the pipeline, the panels and the tests:
// Bezier curves and their lookup texture, the HSL band table, and the colour
// wheel slider mappings.

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- curves
// A curve is a flat list [x0, y0, x1, y1, ...] of cubic Bezier vertices laid
// out P0, out0, in1, P1, out1, in2, P2, ... (2 to 25 anchors).

export const CURVE_CHANNELS = ["all", "red", "green", "blue"];
export const MAX_ANCHORS = 25;
export const IDENTITY_CURVE = Object.freeze([0, 0, 0.3, 0.3, 0.6, 0.6, 1, 1]);

export function curveAnchors(points) {
  const out = [];
  const list = points && points.length >= 8 ? points : IDENTITY_CURVE;
  for (let i = 0; i + 1 < list.length; i += 6) out.push([list[i], list[i + 1]]);
  return out;
}

// Anchors -> flat Bezier vertices with smooth automatic handles.
export function curveFromAnchors(anchors) {
  const sorted = anchors.map(([x, y]) => [clamp(x), clamp(y)]).sort((a, b) => a[0] - b[0]).slice(0, MAX_ANCHORS);
  if (sorted.length < 2) return [...IDENTITY_CURVE];
  const slope = sorted.map((p, i) => {
    const a = sorted[Math.max(0, i - 1)];
    const b = sorted[Math.min(sorted.length - 1, i + 1)];
    return (b[1] - a[1]) / Math.max(1e-6, b[0] - a[0]);
  });
  const out = [sorted[0][0], sorted[0][1]];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const [x0, y0] = sorted[i];
    const [x1, y1] = sorted[i + 1];
    const third = (x1 - x0) / 3;
    out.push(x0 + third, clamp(y0 + slope[i] * third), x1 - third, clamp(y1 - slope[i + 1] * third), x1, y1);
  }
  return out;
}

export function evaluateCurve(points, x) {
  const p = points && points.length >= 8 ? points : IDENTITY_CURVE;
  const last = p.length - 2;
  // Outside the anchors the curve continues as a straight line along the end handle.
  if (x <= p[0]) {
    const dx = p[2] - p[0];
    return clamp(p[1] + (dx > 1e-6 ? (p[3] - p[1]) / dx : 0) * (x - p[0]));
  }
  if (x >= p[last]) {
    const dx = p[last] - p[last - 2];
    return clamp(p[last + 1] + (dx > 1e-6 ? (p[last + 1] - p[last - 1]) / dx : 0) * (x - p[last]));
  }
  let i = 0;
  while (i + 6 < last && x > p[i + 6]) i += 6;
  const bez = (t, o) => {
    const m = 1 - t;
    return m * m * m * p[i + o] + 3 * m * m * t * p[i + 2 + o] + 3 * m * t * t * p[i + 4 + o] + t * t * t * p[i + 6 + o];
  };
  let lo = 0;
  let hi = 1;
  for (let n = 0; n < 20; n += 1) {
    const mid = (lo + hi) / 2;
    if (bez(mid, 0) < x) lo = mid;
    else hi = mid;
  }
  return clamp(bez((lo + hi) / 2, 1));
}

export function isIdentityCurve(points) {
  if (!points || points.length < 8) return true;
  for (let i = 0; i < points.length; i += 2) if (Math.abs(points[i] - points[i + 1]) > 1e-4) return false;
  return Math.abs(points[0]) < 1e-4 && Math.abs(points[points.length - 2] - 1) < 1e-4;
}

export function hasCurves(curves) {
  return Boolean(curves) && CURVE_CHANNELS.some((c) => !isIdentityCurve(curves[c]));
}

// 256 x 1 RGBA: R, G, B hold the channel curves, A holds the "All" (luma) curve.
export function curvesTexture(curves = {}) {
  const data = new Uint8Array(256 * 4);
  const order = ["red", "green", "blue", "all"];
  for (let c = 0; c < 4; c += 1) {
    const points = curves[order[c]];
    for (let i = 0; i < 256; i += 1) data[i * 4 + c] = Math.round(evaluateCurve(points, i / 255) * 255);
  }
  return { width: 256, height: 1, data };
}

// ---------------------------------------------------------------- HSL
// Hue trapezoids [outer left, inner left, inner right, outer right] in
// degrees, the hue shift at slider 100, the saturation factor and the
// lightness divisor of the eight fixed bands.
export const HSL_BANDS = [
  { id: "red", color: "#E64444", range: [315, 330, 5, 20], hue: 0.25, sat: 1, light: 2.7 },
  { id: "orange", color: "#E69444", range: [350, 20, 40, 60], hue: 0.15, sat: 1, light: 2.7 },
  { id: "yellow", color: "#F2F224", range: [25, 50, 70, 90], hue: 0.3, sat: 1, light: 2.7 },
  { id: "green", color: "#45E644", range: [50, 70, 160, 190], hue: 0.3, sat: 1.1, light: 2.7 },
  { id: "cyan", color: "#45E6E6", range: [135, 165, 195, 225], hue: 0.4, sat: 1, light: 2.2 },
  { id: "blue", color: "#4595E6", range: [145, 180, 235, 275], hue: 0.4, sat: 1.2, light: 2 },
  { id: "purple", color: "#9545E6", range: [235, 255, 315, 335], hue: 0.4, sat: 1, light: 2.7 },
  { id: "magenta", color: "#E644E6", range: [255, 285, 335, 5], hue: 0.4, sat: 1, light: 2.7 },
];
export const MAX_PICKS = 10;

const mod = (a, n) => ((a % n) + n) % n;

export function bandWeight([ol, il, ir, or], hue) {
  const d = mod(hue - ol, 360);
  const a = mod(il - ol, 360);
  const b = mod(ir - ol, 360);
  const c = mod(or - ol, 360);
  if (d <= 0 || d >= c) return 0;
  if (d < a) return d / a;
  if (d <= b) return 1;
  return (c - d) / Math.max(1e-6, c - b);
}

export function hslOfHex(hex) {
  const v = String(hex || "#000000").replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  if (d < 1e-6) return [0, 0, l];
  let h = max === r ? mod((g - b) / d, 6) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}

export function hasHsl(hsl) {
  if (!hsl) return false;
  const any = (v) => v && (v.h || v.s || v.l);
  return HSL_BANDS.some((band) => any(hsl[band.id])) || (hsl.picks || []).some(any);
}

// Per-hue deltas (hue in degrees, saturation and lightness in -1..1).
export function hslDeltas(hsl, hue) {
  let h = 0;
  let s = 0;
  let l = 0;
  for (const band of HSL_BANDS) {
    const v = hsl?.[band.id];
    if (!v) continue;
    const w = bandWeight(band.range, hue);
    if (!w) continue;
    h += (v.h || 0) * band.hue * w;
    s += (v.s || 0) * band.sat * w;
    l += ((v.l || 0) / band.light) * w;
  }
  for (const pick of (hsl?.picks || []).slice(0, MAX_PICKS)) {
    const [ph, ps] = hslOfHex(pick.color);
    if (ps < 1e-5) continue;
    const w = bandWeight([mod(ph - 30, 360), mod(ph - 9, 360), mod(ph + 9, 360), mod(ph + 30, 360)], hue);
    if (!w) continue;
    h += (pick.h || 0) * 0.3 * w;
    s += (pick.s || 0) * w;
    l += (pick.l || 0) * 0.37 * w;
  }
  return [h, clamp(s / 100, -1, 1), clamp(l / 100, -1, 1)];
}

// 360 x 1 RGBA, one texel per degree. 128 encodes zero exactly.
export function hslTexture(hsl) {
  const data = new Uint8Array(360 * 4);
  const enc = (v) => Math.round(clamp(v, -1, 1) * 127) + 128;
  for (let i = 0; i < 360; i += 1) {
    const [h, s, l] = hslDeltas(hsl, i);
    data.set([enc(h / 90), enc(s), enc(l), 255], i * 4);
  }
  return { width: 360, height: 1, data };
}

// ---------------------------------------------------------------- wheels
export const PRIMARY_WHEELS = [["lift", "Lift"], ["gamma", "Gamma"], ["gain", "Gain"], ["offset", "Offset"]];
export const LOG_WHEELS = [["shadows", "Shadows"], ["midtones", "Midtones"], ["highlights", "Highlights"], ["offset", "Offset"]];

const unit = (v) => clamp(Number(v) || 0, -1, 1);

export function hasWheel(wheel) {
  return Boolean(wheel) && ["r", "g", "b", "y", "s"].some((k) => wheel[k]);
}
export const hasPrimary = (w) => PRIMARY_WHEELS.some(([k]) => hasWheel(w?.primary?.[k]));
export const hasLog = (w) => LOG_WHEELS.some(([k]) => hasWheel(w?.log?.[k]));

const MAP = {
  lift: (v) => (v > 0 ? 0.5 * v : v),
  liftS: (v) => 0.5 * v,
  gamma: (v) => (v < 0 ? 1 - 4 * v : 1 / (1 + 4 * v)),
  gammaS: (v) => (v < 0 ? 1 - 4 * v : 1 / (1 + 4 * v * v)),
  gain: (v) => (v < 0 ? 1 + 0.999 * v : 1 + 4 * v * v),
  gainS: (v) => (v < 0 ? 1 + 0.999 * v : 1 + 2 * v * v),
  shadows: (v) => (v < 0 ? -2.7 * v * v : v),
  highlights: (v) => (v > 0 ? 3.6 * v * v : v),
};

export function primaryUniforms(wheels) {
  const p = wheels?.primary || {};
  const out = {};
  for (const id of ["lift", "gamma", "gain"]) {
    const w = p[id] || {};
    out[`u_${id}`] = ["r", "g", "b"].map((k) => MAP[id](unit(w[k])));
    out[`u_${id}Y`] = MAP[id](unit(w.y));
    out[`u_${id}S`] = MAP[`${id}S`](unit(w.s));
  }
  const o = p.offset || {};
  // Offset has no separate luma control, so its brightness slider moves R, G and B together.
  out.u_offset = ["r", "g", "b"].map((k) => unit(o[k]) + unit(o.y));
  out.u_offsetS = unit(o.s);
  return out;
}

export function logUniforms(wheels) {
  const p = wheels?.log || {};
  const out = {};
  const rgb = (w, map) => ["r", "g", "b"].map((k) => map(unit(unit(w?.[k]) + unit(w?.y))));
  const same = (v) => v;
  out.u_shadows = rgb(p.shadows, MAP.shadows);
  out.u_shadowsS = MAP.shadows(0.5 * unit(p.shadows?.s));
  out.u_midtones = rgb(p.midtones, same);
  out.u_midtonesS = unit(p.midtones?.s);
  out.u_highlights = rgb(p.highlights, MAP.highlights);
  out.u_highlightsS = MAP.highlights(0.5 * unit(p.highlights?.s));
  out.u_offset = rgb(p.offset, same);
  out.u_offsetS = unit(p.offset?.s);
  out.u_rangeDown = clamp(wheels?.rangeDown ?? 0.333, 0.01, 0.99);
  out.u_rangeUp = clamp(wheels?.rangeUp ?? 0.55, 0.01, 0.99);
  return out;
}

// Wheel puck position (x right, y up, inside the unit circle) <-> R, G, B.
export function puckToRgb(x, y, current = {}) {
  const mean = ((current.r || 0) + (current.g || 0) + (current.b || 0)) / 3;
  const radius = Math.hypot(x, y);
  const k = radius > 1 ? 1 / radius : 1;
  const angle = Math.atan2(y, x);
  const mag = radius * k;
  const channel = (offset) => clamp(mean + mag * Math.cos(angle - offset), -1, 1);
  return { r: channel(0), g: channel((2 * Math.PI) / 3), b: channel((4 * Math.PI) / 3) };
}

export function rgbToPuck({ r = 0, g = 0, b = 0 } = {}) {
  const x = (2 * r - g - b) / 3;
  const y = (g - b) / Math.sqrt(3);
  const radius = Math.hypot(x, y);
  return radius > 1 ? [x / radius, y / radius] : [x, y];
}
