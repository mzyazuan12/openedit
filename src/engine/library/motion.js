// Keyframe animation presets: they write ordinary position and scale
// keyframes, so every one can be edited afterwards on the timeline.

import { findSegment } from "../project.js";
import * as ops from "../ops.js";
import { random } from "./generators.js";

export const MOTION_PATHS = ["transform.x", "transform.y", "transform.scale", "transform.rotation"];

// Each preset: keys(duration µs) → { path: [[t, factor or offset, ease]] }.
// Scale values multiply the clip's own scale; the others are added to it.
// Pans zoom in far enough that the frame stays covered (x, y are in half
// canvas units: scale s leaves s - 1 of spare picture on each side).
const two = (d, from, to, ease = "easeInOut") => [[0, from, ease], [d, to, "linear"]];
const hold = (d, v) => two(d, v, v, "linear");

export const MOTION_PRESETS = [
  { id: "zoom-in", name: "Zoom in", keys: (d) => ({ "transform.scale": two(d, 1, 1.3) }) },
  { id: "zoom-out", name: "Zoom out", keys: (d) => ({ "transform.scale": two(d, 1.3, 1) }) },
  { id: "zoom-punch", name: "Punch in", keys: (d) => ({ "transform.scale": [[0, 1, "backOut"], [Math.min(d, 400_000), 1.25, "linear"], [d, 1.25, "linear"]] }) },
  { id: "zoom-pulse", name: "Pulse", keys: (d) => ({ "transform.scale": [[0, 1, "easeInOut"], [d / 2, 1.15, "easeInOut"], [d, 1, "linear"]] }) },
  { id: "pan-left", name: "Pan left", keys: (d) => ({ "transform.scale": hold(d, 1.25), "transform.x": two(d, 0.24, -0.24) }) },
  { id: "pan-right", name: "Pan right", keys: (d) => ({ "transform.scale": hold(d, 1.25), "transform.x": two(d, -0.24, 0.24) }) },
  { id: "pan-up", name: "Pan up", keys: (d) => ({ "transform.scale": hold(d, 1.25), "transform.y": two(d, 0.24, -0.24) }) },
  { id: "pan-down", name: "Pan down", keys: (d) => ({ "transform.scale": hold(d, 1.25), "transform.y": two(d, -0.24, 0.24) }) },
  { id: "ken-burns-in", name: "Ken Burns in", keys: (d) => ({ "transform.scale": two(d, 1.05, 1.35), "transform.x": two(d, 0, -0.2), "transform.y": two(d, 0, -0.16) }) },
  { id: "ken-burns-out", name: "Ken Burns out", keys: (d) => ({ "transform.scale": two(d, 1.35, 1.05), "transform.x": two(d, 0.2, 0), "transform.y": two(d, 0.16, 0) }) },
  { id: "ken-burns-diagonal", name: "Ken Burns drift", keys: (d) => ({ "transform.scale": two(d, 1.3, 1.3), "transform.x": two(d, -0.22, 0.22), "transform.y": two(d, 0.18, -0.18) }) },
  { id: "rotate-zoom", name: "Turn and zoom", keys: (d) => ({ "transform.scale": two(d, 1.2, 1.4), "transform.rotation": two(d, -3, 3) }) },
  { id: "shake", name: "Shake", keys: (d) => shake(d, 0.035, 1.1) },
  { id: "shake-hard", name: "Hard shake", keys: (d) => shake(d, 0.08, 1.2) },
];

// A new offset every 70 ms, ending where it started.
function shake(d, amount, scale) {
  const step = 70_000;
  const count = Math.max(2, Math.min(600, Math.floor(d / step)));
  const next = random(Math.round(amount * 1000));
  const axis = () => Array.from({ length: count + 1 }, (_, i) => [i === count ? d : i * step, i === 0 || i === count ? 0 : (next() - 0.5) * 2 * amount, "linear"]);
  return { "transform.scale": hold(d, scale), "transform.x": axis(), "transform.y": axis() };
}

function baseValue(segment, path) {
  const key = path.split(".")[1];
  return segment.transform?.[key] ?? (key === "scale" ? 1 : 0);
}

// The keyframes of `presetId` for a segment (other keyframes are kept).
export function motionKeyframes(segment, presetId) {
  const preset = MOTION_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error(`Unknown motion preset: ${presetId}`);
  const out = withoutMotion(segment.keyframes);
  for (const [path, list] of Object.entries(preset.keys(segment.duration))) {
    const base = baseValue(segment, path);
    out[path] = list.map(([t, v, ease]) => ({ t: Math.round(t), v: path === "transform.scale" ? base * v : base + v, ease }));
  }
  return out;
}

export function withoutMotion(keyframes) {
  const out = { ...(keyframes || {}) };
  for (const path of MOTION_PATHS) delete out[path];
  return out;
}

export const canAnimate = (project, segmentId) => Boolean(findSegment(project, segmentId)?.segment.transform);

// Applies (or with presetId null removes) a motion preset on several clips.
export function applyMotion(project, segmentIds, presetId) {
  let next = project;
  for (const id of segmentIds) {
    const found = findSegment(next, id);
    if (!found?.segment.transform || found.track.locked) continue;
    const keyframes = presetId ? motionKeyframes(found.segment, presetId) : withoutMotion(found.segment.keyframes);
    // updateSegment merges objects, so the old map is cleared first.
    next = ops.updateSegment(ops.updateSegment(next, id, { keyframes: null }), id, { keyframes });
  }
  return next;
}
