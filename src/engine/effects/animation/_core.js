// Animation presets (in / out / combo). These are not shaders: each exports
// transform(progress, { duration, period, amount }) -> deltas applied on top of the
// segment's own transform while the animation window is active.
//
// Deltas (every field is always present):
//   x, y       offset in canvas-normalised units: -1..1 spans the full canvas,
//              so 2 = one canvas width/height. +x is right, +y is up.
//   scale      multiplier (1 = unchanged); scaleX / scaleY extra per-axis multipliers
//   rotation   degrees, counter-clockwise
//   opacity    multiplier 0..1
//   blur       blur radius in frame heights (0.02 = 2% of the frame height)
//   clip       { left, right, top, bottom } insets as fractions of the layer (0 = none)
//   reveal     fraction of text characters shown (typewriter); 1 = all
//
// In animations run progress 0 -> 1 over the in window and end exactly at
// identity. Outs are exact mirrors of ins (out(p) = in(1 - p)): they start at
// identity. Combos loop: t = progress * duration seconds, phase = t / period;
// they are identity at t = 0 and periodic in t with that period.

export const IDENTITY = Object.freeze({
  x: 0,
  y: 0,
  scale: 1,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  opacity: 1,
  blur: 0,
  clip: Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 }),
  reveal: 1,
});

export function identity() {
  return { ...IDENTITY, clip: { ...IDENTITY.clip } };
}

function complete(partial) {
  const out = identity();
  for (const [k, v] of Object.entries(partial || {})) {
    if (k === "clip") Object.assign(out.clip, v);
    else out[k] = v;
  }
  return out;
}

const clamp01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : Number.isFinite(t) ? t : 0);

// ---- easing (all map 0 -> 0 and 1 -> 1) ----
export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuint: (t) => 1 - Math.pow(1 - t, 5),
  outBack: (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  outElastic: (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin(((t * 10 - 0.75) * 2 * Math.PI) / 3) + 1),
  outBounce: (t) => {
    const n = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
};

// fn(p, opts) returns a partial delta for progress p in (0, 1); identity at p >= 1.
export function animIn(id, name, fn, extra = {}) {
  return {
    id: `in-${id}`,
    name,
    category: "animation",
    kind: "in",
    group: "In",
    params: [],
    defaultDuration: 0.5,
    ...extra,
    transform(progress, opts = {}) {
      const p = clamp01(progress);
      if (p >= 1) return identity();
      return complete(fn(p, opts));
    },
  };
}

// The exact mirror of an in animation.
export function animOut(inAnim, name, extra = {}) {
  return {
    id: inAnim.id.replace(/^in-/, "out-"),
    name,
    category: "animation",
    kind: "out",
    group: "Out",
    params: [],
    defaultDuration: inAnim.defaultDuration,
    ...(inAnim.text ? { text: true } : {}),
    ...extra,
    transform(progress, opts = {}) {
      return inAnim.transform(1 - clamp01(progress), opts);
    },
  };
}

// fn(phase, opts) with phase = t / period in [0, 1); must be identity at 0
// and continuous across 1 -> 0.
export function animCombo(id, name, period, fn, extra = {}) {
  return {
    id: `combo-${id}`,
    name,
    category: "animation",
    kind: "combo",
    group: "Combo",
    params: [],
    period,
    defaultDuration: period * 2,
    ...extra,
    transform(progress, opts = {}) {
      const duration = Number.isFinite(opts.duration) ? opts.duration : period * 2;
      const per = opts.period > 0 ? opts.period : period;
      const amount = Number.isFinite(opts.amount) ? opts.amount : 1;
      const t = clamp01(progress) * duration;
      let phase = (t / per) % 1;
      if (phase < 0) phase += 1;
      const d = complete(fn(phase, opts));
      if (amount === 1) return d;
      // Scale every delta away from identity by amount.
      const out = identity();
      for (const k of ["x", "y", "rotation", "blur"]) out[k] = d[k] * amount;
      for (const k of ["scale", "scaleX", "scaleY", "opacity", "reveal"]) out[k] = 1 + (d[k] - 1) * amount;
      for (const k of Object.keys(out.clip)) out.clip[k] = d.clip[k] * amount;
      return out;
    },
  };
}

// Smooth compact bump centred at c with half-width w; exactly 0 outside.
export function bumpAt(x, c, w) {
  const u = (x - c) / w;
  return Math.abs(u) >= 1 ? 0 : Math.pow(1 - u * u, 2);
}

export const TAU = Math.PI * 2;
