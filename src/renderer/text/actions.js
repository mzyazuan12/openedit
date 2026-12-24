// Edits made by the text panels. Every function reads the current project from
// the store and commits one undoable change (merged while dragging).

import { useEditor } from "../store.js";
import { createMaterial, findSegment, US } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { setKey, removeKey, animatedValue } from "../../engine/keyframes.js";
import { mergeStyle } from "../../engine/text.js";
import { TEXT_DURATION, sizeToPx, FONT_SIZE } from "../../engine/captions/units.js";
import { addCaptions, applyStyleToCaptions, listCaptions, patchCaptionSegments, setCaptionSub, setCaptionText } from "../../engine/captions/model.js";
import { getTemplate, templateDefaults, templateText } from "../../engine/captions/templates.js";

const state = () => useEditor.getState();
const current = (segmentId) => {
  const s = state();
  const found = findSegment(s.project, segmentId);
  if (!found) return null;
  const material = s.project.materials[found.segment.materialId];
  return { ...found, material, project: s.project, local: s.time - found.segment.start };
};

export const commit = (next, label, mergeKey = null, options = {}) => state().commit(next, { label, mergeKey, ...options });

// The style as drawn at the playhead: material, clip overrides, keyframes.
export function liveStyle(material, segment, local) {
  const style = mergeStyle(material?.style, segment?.style);
  for (const path of Object.keys(segment?.keyframes || {})) {
    if (!path.startsWith("style.") || !segment.keyframes[path]?.length) continue;
    const parts = path.slice(6).split(".");
    const value = animatedValue(segment, path, local);
    if (parts.length === 1) style[parts[0]] = value;
    else style[parts[0]] = { ...(style[parts[0]] || {}), [parts[1]]: value };
  }
  return style;
}

const hexToRgb = (hex) => {
  const n = parseInt(String(hex).replace("#", "").slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

// Writes style values. `patch` holds whole style keys (nested decorations as
// whole objects). With `all`, every caption takes the change.
export function writeStyle(segmentId, patch, { all = false, mergeKey = null, label = "Text style" } = {}) {
  const found = current(segmentId);
  if (!found) return;
  const { segment, material, local } = found;
  let { project } = found;
  let keyframes = segment.keyframes;
  let keyed = false;
  const rest = { ...patch };
  for (const [key, value] of Object.entries(patch)) {
    // Keyframed values get a key at the playhead instead.
    if (keyframes?.[`style.${key}`]?.length) {
      const next = typeof value === "string" && value.startsWith("#") ? hexToRgb(value) : value;
      keyframes = setKey(keyframes, `style.${key}`, local, next);
      keyed = true;
      delete rest[key];
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [inner, v] of Object.entries(value)) {
        const path = `style.${key}.${inner}`;
        if (!keyframes?.[path]?.length) continue;
        if (animatedValue(segment, path, local) !== v) {
          keyframes = setKey(keyframes, path, local, typeof v === "string" && v.startsWith("#") ? hexToRgb(v) : v);
          keyed = true;
        }
      }
    }
  }
  if (Object.keys(rest).length) {
    if (all && material.caption) project = applyStyleToCaptions(project, rest);
    else project = ops.updateMaterial(project, material.id, { style: { ...(material.style || {}), ...rest } });
    const override = segment.style;
    if (override && Object.keys(rest).some((k) => k in override)) {
      const cleaned = Object.fromEntries(Object.entries(override).filter(([k]) => !(k in rest)));
      project = ops.updateSegment(project, segmentId, { style: null });
      project = ops.updateSegment(project, segmentId, { style: cleaned });
    }
  }
  if (keyed) project = ops.updateSegment(project, segmentId, { keyframes });
  commit(project, label, mergeKey ? `${segmentId}:${mergeKey}` : null);
}

// Sets one value inside a decoration object, e.g. ("shadow", "distance", 12).
export function writeDecoration(segmentId, key, inner, value, fallback, options) {
  const found = current(segmentId);
  if (!found) return;
  const base = mergeStyle(found.material?.style, found.segment.style)[key] || fallback;
  writeStyle(segmentId, { [key]: { ...base, [inner]: value } }, { mergeKey: `${key}.${inner}`, ...options });
}

// Clip values (transform, opacity). With `all`, every caption follows.
export function writeClip(segmentId, path, value, { all = false, mergeKey = path } = {}) {
  const found = current(segmentId);
  if (!found) return;
  const { segment, material, project, local } = found;
  if (segment.keyframes?.[path]?.length) {
    commit(ops.updateSegment(project, segmentId, { keyframes: setKey(segment.keyframes, path, local, value) }), "Keyframe", `${segmentId}:kf:${mergeKey}`);
    return;
  }
  const [head, tail] = path.split(".");
  const patch = tail ? { [head]: { [tail]: value } } : { [head]: value };
  const next = all && material.caption ? patchCaptionSegments(project, patch) : ops.updateSegment(project, segmentId, patch);
  commit(next, "Text", `${segmentId}:${mergeKey}`);
}

export function patchClip(segmentId, patch, { all = false, label = "Text", mergeKey = null } = {}) {
  const found = current(segmentId);
  if (!found) return;
  const { material, project } = found;
  const next = all && material.caption ? patchCaptionSegments(project, patch) : ops.updateSegment(project, segmentId, patch);
  commit(next, label, mergeKey ? `${segmentId}:${mergeKey}` : null);
}

export function toggleKeyframes(segmentId, paths, on) {
  const found = current(segmentId);
  if (!found) return;
  const { segment, material, project, local } = found;
  const style = liveStyle(material, segment, local);
  let keyframes = { ...(segment.keyframes || {}) };
  for (const path of paths) {
    if (on) {
      keyframes = removeKey(keyframes, path, local);
      // An empty list clears the path (clip patches merge key by key).
      keyframes[path] ||= [];
      continue;
    }
    let value = path.startsWith("style.") ? path.slice(6).split(".").reduce((v, k) => v?.[k], style) : animatedValue(segment, path, local);
    if (typeof value === "string" && value.startsWith("#")) value = hexToRgb(value);
    if (value === undefined) value = DEFAULT_VALUES[path] ?? 0;
    keyframes = setKey(keyframes, path, local, value);
  }
  commit(ops.updateSegment(project, segmentId, { keyframes }), on ? "Remove keyframe" : "Add keyframe");
}

const DEFAULT_VALUES = { "transform.scale": 1, "transform.scaleX": 1, "transform.scaleY": 1, opacity: 1 };

export function editText(segmentId, text, { sub = false } = {}) {
  const found = current(segmentId);
  if (!found) return;
  const { material, project } = found;
  let next;
  if (material.caption) next = sub ? setCaptionSub(project, segmentId, text) : setCaptionText(project, segmentId, text);
  else next = ops.updateMaterial(project, material.id, sub ? { sub: text } : { text, name: text.slice(0, 30) });
  commit(next, "Edit text", `${segmentId}:${sub ? "sub" : "text"}`);
}

export function editTemplateField(segmentId, key, value) {
  const found = current(segmentId);
  const tpl = found && getTemplate(found.material.template?.id);
  if (!tpl) return;
  const fields = { ...templateDefaults(tpl), ...found.material.template.fields, [key]: value };
  commit(ops.updateMaterial(found.project, found.material.id, { text: templateText(tpl, fields), template: { ...found.material.template, fields } }), "Edit text", `${segmentId}:field:${key}`);
}

export function patchTemplate(segmentId, patch, mergeKey = null) {
  const found = current(segmentId);
  if (!found) return;
  commit(ops.updateMaterial(found.project, found.material.id, { template: { ...found.material.template, ...patch } }), "Text template", mergeKey ? `${segmentId}:${mergeKey}` : null);
}

// Replaces a clip's design with a template, keeping what was typed.
export function applyTemplate(segmentId, id) {
  const found = current(segmentId);
  const tpl = getTemplate(id);
  if (!found || !tpl) return;
  const fields = templateDefaults(tpl);
  const typed = found.material.template ? Object.values(found.material.template.fields || {}) : [found.material.text];
  tpl.fields.forEach((f, i) => {
    if (typed[i] && typed[i] !== "Default text") fields[f.key] = typed[i];
  });
  commit(ops.updateMaterial(found.project, found.material.id, { template: { id, fields, colors: {} }, text: templateText(tpl, fields), name: tpl.name }), "Text template");
}

export function newTextFields(patch = {}) {
  const { style, ...rest } = patch;
  return {
    name: "Default text",
    text: "Default text",
    style: { size: sizeToPx(FONT_SIZE.default), color: "#ffffff", ...(style || {}) },
    ...rest,
  };
}

export function templateFields(tpl) {
  const fields = templateDefaults(tpl);
  return { name: tpl.name, text: templateText(tpl, fields), template: { id: tpl.id, fields, colors: {} } };
}

// Adds a text clip at the playhead on its own track above the video.
export function addText(fields, { duration = TEXT_DURATION, at = null, transform = null } = {}) {
  const s = state();
  const material = createMaterial("text", fields);
  const project = ops.addMaterial(s.project, material);
  const result = ops.addClip(project, material.id, {
    at: at ?? s.time,
    duration,
    fields: transform ? { transform: { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, flipH: false, flipV: false, ...transform } } : {},
  });
  commit(result.project, "Add text", null, { select: [result.segmentId] });
  return result.segmentId;
}

export function addTemplate(id) {
  const tpl = getTemplate(id);
  if (!tpl) return null;
  return addText(templateFields(tpl), { duration: (tpl.duration || 3) * US, transform: tpl.place });
}

export function addCaptionCues(cues, options, label = "Add captions") {
  const result = addCaptions(state().project, cues, options);
  commit(result.project, label, null, { select: result.segmentIds.slice(0, 1) });
  return result.segmentIds;
}

export function applyCaptionTemplate(template) {
  let project = applyStyleToCaptions(state().project, template.style);
  project = patchCaptionSegments(project, { transform: { y: template.y } });
  for (const c of listCaptions(project)) {
    project.materials[c.material.id].captionTemplate = template.id;
    if (template.captionAnim) c.segment.captionAnim = { ...template.captionAnim };
    else delete c.segment.captionAnim;
  }
  commit(project, "Caption template");
}

export function seekTo(time) {
  const s = state();
  if (s.playing) return;
  s.setTime(time);
}
