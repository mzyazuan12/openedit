// Keyframes: per-property lists of { t (µs from segment start), v, ease }.
// `ease` describes the curve from this key to the next one.
// Values may be numbers or [r, g, b] arrays (interpolated per channel).

export const EASINGS = {
  linear: (x) => x,
  easeIn: (x) => x * x * x,
  easeOut: (x) => 1 - (1 - x) ** 3,
  easeInOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
  hold: () => 0,
  backOut: (x) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
  },
  elasticOut: (x) => (x === 0 || x === 1 ? x : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
  bounceOut: (x) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (x < 1 / d1) return n1 * x * x;
    if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
    if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
    return n1 * (x -= 2.625 / d1) * x + 0.984375;
  },
};

// Cubic bezier easing (x1, y1, x2, y2), as CSS defines it.
export function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const error = sampleX(t) - x;
      if (Math.abs(error) < 1e-6) break;
      const d = slopeX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= error / d;
    }
    t = Math.min(1, Math.max(0, t));
    return sampleY(t);
  };
}

function easeFn(ease) {
  if (!ease) return EASINGS.linear;
  if (typeof ease === "string") return EASINGS[ease] || EASINGS.linear;
  if (Array.isArray(ease) && ease.length === 4) return bezier(...ease);
  return EASINGS.linear;
}

function lerp(a, b, k) {
  if (Array.isArray(a) && Array.isArray(b)) return a.map((value, i) => value + (b[i] - value) * k);
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * k;
  return k < 1 ? a : b;
}

export function valueAt(list, t) {
  if (!list || list.length === 0) return undefined;
  if (t <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 0; i < list.length - 1; i += 1) {
    const a = list[i];
    const b = list[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t;
      const k = span <= 0 ? 1 : easeFn(a.ease)((t - a.t) / span);
      return lerp(a.v, b.v, k);
    }
  }
  return last.v;
}

// Reads a dotted property ("transform.x", "adjust.brightness", "opacity") from
// a segment, with its keyframes applied at local time `t`.
export function animatedValue(segment, path, t) {
  const list = segment.keyframes?.[path];
  if (list && list.length) return valueAt(list, t);
  return path.split(".").reduce((value, key) => (value == null ? value : value[key]), segment);
}

// Returns a copy of `segment` with every keyframed property set to its value
// at local time `t`.
export function applyKeyframes(segment, t) {
  const keys = segment.keyframes ? Object.keys(segment.keyframes) : [];
  if (!keys.length) return segment;
  const out = { ...segment };
  for (const path of keys) {
    const list = segment.keyframes[path];
    if (!list || !list.length) continue;
    const parts = path.split(".");
    let target = out;
    for (let i = 0; i < parts.length - 1; i += 1) {
      target[parts[i]] = { ...(target[parts[i]] || {}) };
      target = target[parts[i]];
    }
    target[parts[parts.length - 1]] = valueAt(list, t);
  }
  return out;
}

// Adds or replaces the key at time `t` for `path`; returns a new keyframes map.
export function setKey(keyframes, path, t, v, ease = "linear") {
  const map = { ...(keyframes || {}) };
  const list = [...(map[path] || [])].filter((key) => Math.abs(key.t - t) > 1000);
  list.push({ t: Math.round(t), v, ease });
  list.sort((a, b) => a.t - b.t);
  map[path] = list;
  return map;
}

export function removeKey(keyframes, path, t) {
  const map = { ...(keyframes || {}) };
  const list = (map[path] || []).filter((key) => Math.abs(key.t - t) > 1000);
  if (list.length) map[path] = list;
  else delete map[path];
  return map;
}

export function hasKeyAt(keyframes, path, t) {
  return Boolean(keyframes?.[path]?.some((key) => Math.abs(key.t - t) <= 1000));
}

// ---------------------------------------------------------------- editing

// The keyframe menu: the four basic curves first, then the preset gallery.
export const BASIC_EASES = [
  { id: "easeIn", name: "Ease in", ease: "easeIn" },
  { id: "easeOut", name: "Ease out", ease: "easeOut" },
  { id: "easeInOut", name: "Easing", ease: "easeInOut" },
  { id: "linear", name: "Linear", ease: "linear" },
];

export const EASE_PRESETS = [
  { id: "sineIn", name: "Sine in", ease: [0.12, 0, 0.39, 0] },
  { id: "sineOut", name: "Sine out", ease: [0.61, 1, 0.88, 1] },
  { id: "sineInOut", name: "Sine in and out", ease: [0.37, 0, 0.63, 1] },
  { id: "quadInOut", name: "Quad in and out", ease: [0.45, 0, 0.55, 1] },
  { id: "expoIn", name: "Expo in", ease: [0.7, 0, 0.84, 0] },
  { id: "expoOut", name: "Expo out", ease: [0.16, 1, 0.3, 1] },
  { id: "backIn", name: "Back in", ease: [0.36, 0, 0.66, -0.56] },
  { id: "backOut", name: "Back out", ease: [0.34, 1.56, 0.64, 1] },
  { id: "elasticOut", name: "Elastic out", ease: "elasticOut" },
  { id: "bounceOut", name: "Bounce out", ease: "bounceOut" },
  { id: "hold", name: "Hold", ease: "hold" },
];

const PROPERTY_NAMES = {
  "transform.x": "Position X",
  "transform.y": "Position Y",
  "transform.scale": "Scale",
  "transform.scaleX": "Width scale",
  "transform.scaleY": "Height scale",
  "transform.rotation": "Rotate",
  opacity: "Opacity",
  volume: "Volume",
  intensity: "Intensity",
  "adjust.lightSensation": "Brilliance",
};

export function propertyName(path) {
  if (PROPERTY_NAMES[path]) return PROPERTY_NAMES[path];
  const last = path.split(".").pop().replace(/([A-Z])/g, " $1").toLowerCase();
  return last.charAt(0).toUpperCase() + last.slice(1);
}

const TOL = 1000;

// Every distinct keyframe time of a clip, sorted.
export function keyTimes(keyframes) {
  const times = [];
  for (const list of Object.values(keyframes || {})) {
    for (const key of list) if (!times.some((t) => Math.abs(t - key.t) <= TOL)) times.push(key.t);
  }
  return times.sort((a, b) => a - b);
}

function mapLists(keyframes, paths, fn) {
  const map = { ...(keyframes || {}) };
  for (const path of paths || Object.keys(map)) {
    if (!map[path]) continue;
    const list = fn(map[path]);
    if (list.length) map[path] = list;
    else delete map[path];
  }
  return map;
}

// Retimes the keys at `from` to `to` (all properties, or only `paths`). A key
// already at the destination is replaced by the one being moved.
export function moveKeys(keyframes, paths, from, to) {
  return mapLists(keyframes, paths, (list) => {
    const moving = list.find((key) => Math.abs(key.t - from) <= TOL);
    if (!moving) return list;
    return [...list.filter((key) => key !== moving && Math.abs(key.t - to) > TOL), { ...moving, t: Math.round(to) }].sort((a, b) => a.t - b.t);
  });
}

export function setEaseAt(keyframes, paths, t, ease) {
  return mapLists(keyframes, paths, (list) => list.map((key) => (Math.abs(key.t - t) <= TOL ? { ...key, ease } : key)));
}

export function removeKeysAt(keyframes, paths, t) {
  return mapLists(keyframes, paths, (list) => list.filter((key) => Math.abs(key.t - t) > TOL));
}

export function shiftKeys(keyframes, delta) {
  return mapLists(keyframes, null, (list) => list.map((key) => ({ ...key, t: Math.round(key.t + delta) })));
}

export function scaleKeys(keyframes, factor) {
  return mapLists(keyframes, null, (list) => list.map((key) => ({ ...key, t: Math.round(key.t * factor) })));
}
