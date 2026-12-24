// "My presets": the reusable part of a clip's look, taken from one clip and
// put onto others. Pure functions; storage lives in the renderer.

import { findSegment } from "../project.js";
import * as ops from "../ops.js";

const materialOf = (project, segment) => project.materials[segment.materialId] || {};
const isText = (project, segment) => materialOf(project, segment).kind === "text" && !materialOf(project, segment).template;
const hasTransform = (_project, segment) => Boolean(segment.transform);
const isVisual = (project, segment) => ["video", "image", "compound"].includes(materialOf(project, segment).kind);
const plain = (value) => value && typeof value === "object" && !Array.isArray(value);

function merge(base = {}, over = {}) {
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) out[key] = plain(value) && plain(out[key]) ? merge(out[key], value) : value;
  return out;
}

const changed = (values) => Object.values(values || {}).some((v) => (plain(v) ? changed(v) : Array.isArray(v) ? v.length > 0 : Boolean(v)));

export const PRESET_KINDS = [
  {
    id: "text",
    name: "Text style",
    accepts: isText,
    capture: (project, segment) => ({ style: structuredClone(merge(materialOf(project, segment).style, segment.style)) }),
    patch: (values) => ({ style: structuredClone(values.style) }),
  },
  {
    id: "adjust",
    name: "Adjustment",
    accepts: (project, segment) => isVisual(project, segment) || materialOf(project, segment).kind === "adjust",
    capture: (_p, segment) => (changed(segment.adjust) ? { adjust: structuredClone(segment.adjust) } : null),
    patch: (values) => ({ adjust: structuredClone(values.adjust) }),
  },
  {
    id: "effects",
    name: "Effects",
    accepts: isVisual,
    capture: (_p, segment) => (segment.effects?.length || segment.filter ? structuredClone({ effects: segment.effects || [], filter: segment.filter || null }) : null),
    patch: (values) => structuredClone({ effects: values.effects, filter: values.filter }),
  },
  {
    id: "animation",
    name: "Animation",
    accepts: hasTransform,
    capture: (_p, segment) => {
      const any = Object.values(segment.animations || {}).some(Boolean) || Object.values(segment.textAnim || {}).some(Boolean);
      return any ? structuredClone({ animations: segment.animations || null, textAnim: segment.textAnim || null }) : null;
    },
    patch: (values, project, segment) => {
      const out = { animations: { in: null, out: null, combo: null, ...structuredClone(values.animations || {}) } };
      if (isText(project, segment)) out.textAnim = structuredClone(values.textAnim || null);
      // Animations longer than the clip are shortened to fit it.
      for (const slot of ["in", "out"]) if (out.animations[slot]?.duration > segment.duration) out.animations[slot].duration = segment.duration;
      return out;
    },
  },
  {
    id: "transform",
    name: "Transform",
    accepts: hasTransform,
    capture: (_p, segment) => structuredClone({ transform: segment.transform, opacity: segment.opacity ?? 1, blend: segment.blend || "normal" }),
    patch: (values) => structuredClone(values),
  },
];

export const presetKind = (id) => PRESET_KINDS.find((k) => k.id === id);

export function capturePreset(project, segmentId, kindId) {
  const found = findSegment(project, segmentId);
  const kind = presetKind(kindId);
  if (!found || !kind || !kind.accepts(project, found.segment)) return null;
  return kind.capture(project, found.segment);
}

// Returns { project, count }: count is how many clips took the preset.
export function applyPreset(project, segmentIds, preset) {
  const kind = presetKind(preset.kind);
  let next = project;
  let count = 0;
  for (const id of segmentIds) {
    const found = findSegment(next, id);
    if (!kind || !found || found.track.locked || !kind.accepts(next, found.segment)) continue;
    const patch = kind.patch(preset.values, next, found.segment);
    // updateSegment merges objects; a preset replaces them, so clear first.
    next = ops.updateSegment(next, id, Object.fromEntries(Object.keys(patch).map((key) => [key, null])));
    next = ops.updateSegment(next, id, patch);
    count += 1;
  }
  return { project: next, count };
}
