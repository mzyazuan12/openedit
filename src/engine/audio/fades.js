// Fade curves and the per-clip gain envelope used by preview and export.
// A fade-in curve f(x) maps 0..1 → 0..1; fade-out uses f(1 - x).

export const FADE_SHAPES = [
  { id: "linear", name: "Linear", curve: (x) => x },
  { id: "exponential", name: "Slow start", curve: (x) => x * x * x },
  { id: "logarithmic", name: "Fast start", curve: (x) => 1 - (1 - x) ** 3 },
  { id: "sCurve", name: "S-curve", curve: (x) => x * x * (3 - 2 * x) },
  { id: "equalPower", name: "Equal power", curve: (x) => Math.sin((x * Math.PI) / 2) },
];

const BY_ID = new Map(FADE_SHAPES.map((s) => [s.id, s.curve]));

export function fadeCurve(shape) {
  return BY_ID.get(shape) || BY_ID.get("linear");
}

// Fade gain at `local` µs from the clip start. Reads segment.fadeIn/fadeOut
// (µs) and segment.fadeInShape/fadeOutShape (default "linear").
export function fadeGain(segment, local) {
  let gain = 1;
  const fi = segment.fadeIn || 0;
  const fo = segment.fadeOut || 0;
  if (fi > 0 && local < fi) gain *= fadeCurve(segment.fadeInShape)(Math.max(0, local) / fi);
  const outStart = segment.duration - fo;
  if (fo > 0 && local > outStart) gain *= fadeCurve(segment.fadeOutShape)(Math.max(0, (segment.duration - local) / fo));
  return gain;
}

// Gain curve for export: `steps` samples across [from, to] µs of the clip.
// `volumeAt(local)` supplies the (keyframed) volume; fades multiply on top.
export function gainEnvelope(segment, volumeAt, from, to, steps) {
  const curve = new Float32Array(Math.max(2, steps));
  const n = curve.length;
  for (let i = 0; i < n; i += 1) {
    const local = from + ((to - from) * i) / (n - 1);
    curve[i] = Math.max(0, volumeAt(local) * fadeGain(segment, local));
  }
  return curve;
}

// Crossfade between two touching or overlapping audio clips: both fades get
// the overlap length with the equal-power shape.
export function crossfadePatch(a, b, length) {
  const n = Math.max(0, Math.round(length));
  return {
    a: { fadeOut: n, fadeOutShape: "equalPower" },
    b: { fadeIn: n, fadeInShape: "equalPower" },
  };
}
