// Pure project edits for the colour, mask, key and retouch panels.

import { setKey, removeKey, hasKeyAt, animatedValue } from "../../engine/keyframes.js";
import { findSegment, DEFAULT_ADJUST } from "../../engine/project.js";

export function getPath(object, path) {
  return path.split(".").reduce((value, key) => (value == null ? value : value[key]), object);
}

export function setPath(object, path, value) {
  const [head, ...rest] = path.split(".");
  return { ...object, [head]: rest.length ? setPath(object?.[head] ?? {}, rest.join("."), value) : value };
}

// New project with `fn(segment)` in place of the segment (locked tracks stay).
export function patchSegment(project, segmentId, fn) {
  const found = findSegment(project, segmentId);
  if (!found || found.track.locked) return project;
  const segment = fn(found.segment);
  if (segment === found.segment) return project;
  return {
    ...project,
    tracks: project.tracks.map((track) => (track.id === found.track.id ? { ...track, segments: track.segments.map((s) => (s.id === segmentId ? segment : s)) } : track)),
  };
}

// Writes { path: value }. A keyframed property gets a key at `local` instead.
export function writeSegment(segment, values, local) {
  let next = segment;
  for (const [path, value] of Object.entries(values)) {
    if (next.keyframes?.[path]?.length) next = { ...next, keyframes: setKey(next.keyframes, path, local, value) };
    else next = setPath(next, path, value);
  }
  return next;
}

// Sets every path back to its default and drops its keyframes.
export function resetSegment(segment, defaults) {
  let next = segment;
  const keyframes = { ...(segment.keyframes || {}) };
  for (const [path, value] of Object.entries(defaults)) {
    delete keyframes[path];
    next = setPath(next, path, value);
  }
  return { ...next, keyframes };
}

export function hasKeys(segment, paths, local) {
  return paths.length > 0 && paths.every((path) => hasKeyAt(segment.keyframes, path, local));
}

// Adds a key on every path at `local`, or removes them when all have one.
export function toggleKeys(segment, paths, local, defaults = {}) {
  const on = hasKeys(segment, paths, local);
  let next = segment;
  for (const path of paths) {
    const value = animatedValue(next, path, local) ?? defaults[path] ?? 0;
    if (on) {
      const keyframes = removeKey(next.keyframes, path, local);
      // Removing the last key leaves the value where it was.
      next = { ...(keyframes[path] ? next : setPath(next, path, value)), keyframes };
    } else {
      next = { ...next, keyframes: setKey(next.keyframes, path, local, value) };
    }
  }
  return next;
}

export function neighbourKeys(segment, paths, local) {
  const times = paths.flatMap((path) => (segment.keyframes?.[path] || []).map((key) => key.t));
  const before = times.filter((t) => t < local - 1000);
  const after = times.filter((t) => t > local + 1000);
  return { prev: before.length ? Math.max(...before) : null, next: after.length ? Math.min(...after) : null };
}

// ---------------------------------------------------------------- adjust

// The "Adjust" sliders in CapCut's order. `min` is 0 or -100.
export const ADJUST_BLOCKS = [
  ["Color", [["temperature", "Temp", -100, ["#0729FF", "#FFE500"]], ["tint", "Tint", -100, ["#229500", "#EA00FF"]], ["saturation", "Saturation", -100, ["#343337", "#FF0000"]]]],
  ["Lightness", [["brightness", "Exposure", -100], ["contrast", "Contrast", -100], ["highlights", "Highlight", -100], ["shadows", "Shadow", -100], ["whites", "Whites", -100], ["blacks", "Blacks", -100], ["lightSensation", "Brilliance", -100]]],
  ["Effects", [["sharpen", "Sharpen", 0], ["clarity", "Clarity", 0], ["grain", "Grain", 0], ["fade", "Fade", 0], ["vignette", "Vignette", -100], ["dehaze", "Dehaze", 0], ["backlight", "Backlight", 0]]],
];

export const ADJUST_DEFAULTS = Object.freeze({
  ...Object.fromEntries(ADJUST_BLOCKS.flatMap(([, rows]) => rows).map(([key]) => [`adjust.${key}`, 0])),
  // Older projects may carry these two; the group reset clears them.
  "adjust.exposure": 0,
  "adjust.hue": 0,
});

export const isVisualSegment = (project, track, segment) => track.kind !== "audio" && ["video", "image", "compound"].includes(project.materials[segment.materialId]?.kind);
export const isAdjustSegment = (project, segment) => project.materials[segment.materialId]?.kind === "adjust";

const copy = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));

// Gives `adjust` (and its keyframes-free values) to every segment `match` picks.
export function setAdjustEverywhere(project, adjust, match) {
  let changed = 0;
  const tracks = project.tracks.map((track) => {
    if (track.locked) return track;
    return {
      ...track,
      segments: track.segments.map((segment) => {
        if (!match(project, track, segment)) return segment;
        changed += 1;
        const keyframes = Object.fromEntries(Object.entries(segment.keyframes || {}).filter(([path]) => !path.startsWith("adjust.")));
        return { ...segment, adjust: { ...DEFAULT_ADJUST, ...copy(adjust) }, keyframes };
      }),
    };
  });
  return changed ? { ...project, tracks } : project;
}

// The adjust values of a segment as shown at `local`, without its mask and the
// per-clip measurements (auto, colour match) that only make sense on that clip.
export function portableAdjust(segment, local) {
  let shown = segment;
  for (const path of Object.keys(segment.keyframes || {})) {
    if (path.startsWith("adjust.") && segment.keyframes[path].length) shown = setPath(shown, path, animatedValue(segment, path, local));
  }
  const { mask, auto, match, correct, ...rest } = shown.adjust || {};
  return copy(rest);
}

// ---------------------------------------------------------------- masks

export const MASK_SHAPES = [
  ["linear", "Split"],
  ["filmstrip", "Filmstrip"],
  ["mirror", "Mirror"],
  ["circle", "Circle"],
  ["rectangle", "Rectangle"],
  ["star", "Stars"],
  ["heart", "Heart"],
  ["text", "Text"],
  ["brush", "Brush"],
  ["pen", "Pen"],
];

export const LINE_MASKS = new Set(["linear", "mirror", "filmstrip"]);
export const DRAWN_MASKS = new Set(["text", "brush", "pen"]);

// Every key is always present: the project merges objects one level deep.
export function makeMask(id, size = {}, previous = null) {
  const width = size.width || 16;
  const height = size.height || 9;
  const square = [(0.5 * height) / width, 0.5];
  const shape = {
    linear: [1, 1],
    mirror: [1, 0.3],
    filmstrip: [1, 0.4],
    circle: square,
    star: square,
    heart: square,
    rectangle: [0.5, 0.5],
  }[id] || [1, 1];
  const params = id === "rectangle" ? { radius: 0 } : id === "star" ? { points: 5, inner: 45 } : id === "filmstrip" ? { gap: 20 } : {};
  return {
    id,
    center: [0.5, 0.5],
    size: shape,
    rotation: 0,
    feather: 0,
    invert: previous?.invert || false,
    expansion: 0,
    zoom: 100,
    ratioLock: false,
    params,
    text: id === "text" ? { content: "Text", font: "Helvetica Neue", bold: true, italic: false, spacing: 0, lineSpacing: 0, align: "center" } : null,
    path: [],
    closed: false,
    strokes: [],
  };
}
