// Text animations that need per-character or per-word drawing, plus caption
// (spoken word) animations. Whole-layer in/out/loop presets stay in the effect
// registry; these run inside the text renderer.
//
// Unit transform: (p 0..1, ctx { i, n, dir }) -> { dx, dy (em), scale, rot
// (radians), alpha, hue (degrees) }. In animations end at identity; out
// animations are their mirror.

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const outCubic = (p) => 1 - (1 - p) ** 3;
const outBack = (p, s = 2.2) => 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2;
const TAU = Math.PI * 2;

const DIRS = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] };
const slide = (distance, fallback) => (p, { dir }) => {
  const [x, y] = DIRS[dir] || DIRS[fallback];
  const rest = 1 - outCubic(p);
  return { dx: x * distance * rest, dy: y * distance * rest, alpha: clamp01(p * 2) };
};

const enter = (id, name, unit, fn, extra = {}) => ({ id, name, kind: "in", unit, fn, duration: 800_000, ...extra });

export const TEXT_IN = [
  enter("typewriter", "Typewriter", "char", (p) => ({ alpha: p > 0 ? 1 : 0 }), { step: true, duration: 1_500_000 }),
  enter("letter-fade", "Letter fade", "char", (p) => ({ alpha: p })),
  enter("letter-rise", "Letter rise", "char", slide(0.7, "up"), { directions: ["up", "down", "left", "right"] }),
  enter("letter-pop", "Letter pop", "char", (p) => ({ scale: p <= 0 ? 0 : outBack(p), alpha: clamp01(p * 3) })),
  enter("letter-spin", "Letter spin", "char", (p) => ({ rot: (1 - outCubic(p)) * -Math.PI, scale: outCubic(p), alpha: clamp01(p * 2) })),
  enter("letter-zoom", "Letter zoom", "char", (p) => ({ scale: 2.4 - 1.4 * outCubic(p), alpha: p })),
  enter("letter-drop", "Letter drop", "char", (p) => ({ dy: -1.6 * (1 - outBack(p, 1.4)), alpha: clamp01(p * 3) })),
  enter("word-rise", "Word rise", "word", slide(0.8, "up"), { directions: ["up", "down", "left", "right"] }),
  enter("word-pop", "Word pop", "word", (p) => ({ scale: p <= 0 ? 0 : outBack(p), alpha: clamp01(p * 3) })),
  enter("word-slam", "Word slam", "word", (p) => ({ scale: 3 - 2 * outCubic(p), alpha: clamp01(p * 2) })),
  enter("wave-in", "Wave in", "char", (p, { i }) => ({ dy: Math.sin(p * Math.PI * 2 + i * 0.5) * 0.4 * (1 - p), alpha: clamp01(p * 2) })),
  enter("scatter", "Scatter", "char", (p, { i }) => {
    const rest = 1 - outCubic(p);
    return { dx: Math.sin(i * 12.9898) * 1.4 * rest, dy: Math.sin(i * 78.233) * 1.4 * rest, rot: Math.sin(i * 39.425) * rest, alpha: p };
  }),
];

export const TEXT_OUT = TEXT_IN.map((a) => ({
  ...a,
  kind: "out",
  name: a.id === "typewriter" ? "Erase" : a.name,
  fn: (p, c) => a.fn(1 - p, c),
  reverse: true,
}));

const loop = (id, name, unit, period, fn) => ({ id, name, kind: "loop", unit, period, fn, duration: period });

export const TEXT_LOOP = [
  loop("wave", "Wave", "char", 1_200_000, (t, { i }) => ({ dy: Math.sin(TAU * t - i * 0.6) * 0.18 })),
  loop("jiggle", "Jiggle", "char", 500_000, (t, { i }) => ({ rot: Math.sin(TAU * t + i * 2.3) * 0.12 })),
  loop("bounce", "Bounce", "char", 900_000, (t, { i, n }) => ({ dy: -Math.max(0, Math.sin(TAU * (t - i / Math.max(1, n)))) * 0.3 })),
  loop("blink", "Blink", "all", 1_000_000, (t) => ({ alpha: 0.55 + 0.45 * Math.cos(TAU * t) })),
  loop("pulse", "Pulse", "word", 1_200_000, (t, { i }) => ({ scale: 1 + Math.max(0, Math.sin(TAU * t - i * 0.9)) * 0.12 })),
  loop("float", "Float", "word", 2_000_000, (t, { i }) => ({ dy: Math.sin(TAU * t + i * 1.7) * 0.1, dx: Math.cos(TAU * t + i) * 0.05 })),
  loop("swing", "Swing", "word", 1_600_000, (t, { i }) => ({ rot: Math.sin(TAU * t + i * 0.8) * 0.09 })),
  loop("rainbow", "Rainbow", "char", 2_000_000, (t, { i, n }) => ({ hue: (t + i / Math.max(1, n)) * 360 })),
];

// Caption animations follow the spoken word (segment.words).
export const CAPTION_ANIMATIONS = [
  { id: "karaoke", name: "Karaoke fill" },
  { id: "word-color", name: "Spoken word" },
  { id: "read-along", name: "Read along" },
  { id: "word-pop", name: "Word pop" },
  { id: "word-bounce", name: "Word bounce" },
  { id: "word-box", name: "Word box" },
  { id: "word-underline", name: "Underline" },
  { id: "word-reveal", name: "Word by word" },
  { id: "one-word", name: "One word" },
  { id: "line-focus", name: "Line by line" },
  { id: "typewriter", name: "Typewriter" },
  { id: "dim-unspoken", name: "Highlight ahead" },
];

const LISTS = { in: TEXT_IN, out: TEXT_OUT, loop: TEXT_LOOP };

export function getTextAnimation(kind, id) {
  return LISTS[kind]?.find((a) => a.id === id) || null;
}

export function getCaptionAnimation(id) {
  return CAPTION_ANIMATIONS.find((a) => a.id === id) || null;
}

// Which text animations are running at `local` µs. segment.textAnim is
// { in: { id, duration, unit, direction }, out: {...}, loop: { id, period } }.
export function activeTextAnimations(segment, local) {
  const spec = segment?.textAnim;
  const out = [];
  if (!spec) return out;
  const duration = segment.duration || 0;
  if (spec.loop?.id) {
    const def = getTextAnimation("loop", spec.loop.id);
    if (def) {
      const period = spec.loop.period || def.period;
      out.push({ def, t: (local % period) / period, unit: spec.loop.unit || def.unit });
    }
  }
  if (spec.in?.id) {
    const def = getTextAnimation("in", spec.in.id);
    const length = spec.in.duration || def?.duration || 0;
    if (def && local < length) out.push({ def, p: clamp01(local / Math.max(1, length)), unit: spec.in.unit || def.unit, dir: spec.in.direction });
  }
  if (spec.out?.id) {
    const def = getTextAnimation("out", spec.out.id);
    const length = spec.out.duration || def?.duration || 0;
    const start = duration - length;
    if (def && local >= start) out.push({ def, p: clamp01((local - start) / Math.max(1, length)), unit: spec.out.unit || def.unit, dir: spec.out.direction });
  }
  return out;
}

// Combined transform for unit `i` of `n`. Units start one after another.
export function unitTransform(active, i, n) {
  const out = { dx: 0, dy: 0, scale: 1, rot: 0, alpha: 1, hue: null };
  for (const item of active) {
    let value;
    if (item.def.kind === "loop") {
      value = item.def.fn(item.t, { i, n });
    } else {
      const reverse = Boolean(item.def.reverse);
      const order = reverse ? n - 1 - i : i;
      let local;
      if (item.def.step) {
        const q = reverse ? 1 - item.p : item.p;
        local = q * n > order + 1e-6 || q >= 1 ? 1 : 0;
      } else {
        const window = n <= 1 ? 1 : Math.max(0.25, 2 / (n + 1));
        const start = n <= 1 ? 0 : (order / (n - 1)) * (1 - window);
        const q = reverse ? 1 - item.p : item.p;
        local = clamp01((q - start) / window);
      }
      value = item.def.fn(reverse ? 1 - local : local, { i, n, dir: item.dir });
    }
    out.dx += value.dx || 0;
    out.dy += value.dy || 0;
    out.scale *= value.scale ?? 1;
    out.rot += value.rot || 0;
    out.alpha *= value.alpha ?? 1;
    if (value.hue != null) out.hue = value.hue;
  }
  return out;
}

// Spoken state of every word at time `t` (same origin as the word times).
export function wordStates(words, t) {
  let active = -1;
  for (let i = 0; i < words.length; i += 1) if (t >= words[i].start) active = i;
  return words.map((w, i) => {
    if (i < active) return { state: "spoken", progress: 1 };
    if (i > active) return { state: "unspoken", progress: 0 };
    const progress = clamp01((t - w.start) / Math.max(1, w.end - w.start));
    return { state: "active", progress };
  });
}
