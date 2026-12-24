// Templates: a project (or a range of one) with some clips turned into empty
// slots and its texts left editable. Pure functions: project in, plain JSON out.
//
//   template { format: "openedit-template", version, id, name, createdAt,
//              thumbnail, duration, project, slots: [slot], texts: [text] }
//   slot     { id (placeholder material id), segmentId, label, kind, seconds, start }
//   text     { key, label, value }

import { uid, projectDuration, createProject, normalizeProject, US } from "../project.js";
import { retime } from "../resolve.js";
import { shiftKeys } from "../keyframes.js";
import * as ops from "../ops.js";
import { getTemplate } from "../captions/templates.js";

const MEDIA = new Set(["video", "image"]);
const MIN_PIECE = Math.round(US / 30);
// Fields that belong to the media they were made from, not to the slot.
const MEDIA_FIELDS = ["audioOverride", "processedPath", "tracking", "beats"];

// Every timeline of a project: its own tracks plus those of compound clips.
function timelines(project) {
  const out = [project.tracks];
  for (const material of Object.values(project.materials)) if (material.kind === "compound" && material.timeline) out.push(material.timeline.tracks);
  return out;
}

function segmentsOf(project) {
  return timelines(project).flatMap((tracks) => tracks.flatMap((t) => t.segments));
}

// Clips that can become slots: imported pictures and videos (not colour
// cards, stickers and other library assets).
export function replaceableClips(project) {
  return segmentsOf(ops.rootProject(project))
    .map((segment) => ({ segment, material: project.materials[segment.materialId] }))
    .filter(({ material }) => material && MEDIA.has(material.kind) && !material.generated)
    .sort((a, b) => a.segment.start - b.segment.start);
}

// The part of the project between start and end, moved to time zero.
export function cutRange(project, range) {
  const next = structuredClone(ops.rootProject(project));
  if (!range) return next;
  const from = Math.max(0, Math.min(range.start, range.end));
  const to = Math.max(range.start, range.end);
  for (const track of next.tracks) {
    track.segments = track.segments.flatMap((segment) => {
      const lo = Math.max(segment.start, from);
      const hi = Math.min(segment.start + segment.duration, to);
      if (hi - lo < MIN_PIECE) return [];
      const head = lo - segment.start;
      const cutTail = hi < segment.start + segment.duration;
      const piece = { ...segment, ...retime(segment, head, hi - segment.start), start: lo - from };
      if (head > 0) {
        piece.fadeIn = 0;
        if (piece.animations) piece.animations = { ...piece.animations, in: null };
        piece.keyframes = shiftKeys(piece.keyframes, -head);
        if (piece.words) piece.words = piece.words.map((w) => ({ ...w, start: w.start - head, end: w.end - head })).filter((w) => w.end > 0);
      }
      if (cutTail) {
        piece.fadeOut = 0;
        piece.transition = piece.transition === undefined ? undefined : null;
        if (piece.animations) piece.animations = { ...piece.animations, out: null };
      }
      return [piece];
    });
  }
  next.tracks = next.tracks.filter((t) => t.main || t.segments.length);
  next.markers = (next.markers || []).filter((m) => m.time >= from && m.time < to).map((m) => ({ ...m, time: m.time - from }));
  return next;
}

function pruneMaterials(project) {
  const used = new Set();
  const visit = (tracks) => {
    for (const track of tracks) {
      for (const segment of track.segments) {
        if (used.has(segment.materialId)) continue;
        used.add(segment.materialId);
        const material = project.materials[segment.materialId];
        if (material?.kind === "compound") visit(material.timeline?.tracks || []);
      }
    }
  };
  visit(project.tracks);
  for (const id of Object.keys(project.materials)) if (!used.has(id)) delete project.materials[id];
}

function textsOf(project) {
  const out = [];
  const seenMaterials = new Set();
  let n = 0;
  const clips = segmentsOf(project).sort((a, b) => a.start - b.start);
  for (const segment of clips) {
    const material = project.materials[segment.materialId];
    if (material?.kind !== "text") continue;
    if (material.template) {
      if (seenMaterials.has(material.id)) continue;
      seenMaterials.add(material.id);
      for (const field of getTemplate(material.template.id)?.fields || []) {
        const value = material.template.fields?.[field.key] ?? field.default;
        out.push({ key: `${material.id}:${field.key}`, materialId: material.id, field: field.key, label: field.label || field.key, value: String(value ?? "") });
      }
      continue;
    }
    n += 1;
    out.push({ key: segment.id, segmentId: segment.id, label: material.caption ? `Caption ${n}` : `Text ${n}`, value: String(segment.text ?? material.text ?? "") });
  }
  return out;
}

// options: range {start,end}, slots: Set/array of segment ids to open as slots
// (default: every replaceable clip), name, thumbnail, now.
export function makeTemplate(source, { name = "Template", range = null, slots = null, thumbnail = null, now = Date.now() } = {}) {
  const project = cutRange(source, range);
  project.compoundStack = undefined;
  project.cover = null;
  const chosen = slots ? new Set(slots) : null;
  const list = [];
  for (const { segment } of replaceableClips(project)) {
    // A clip split by the range keeps its id, so the choice still applies.
    if (chosen && !chosen.has(segment.id)) continue;
    const material = project.materials[segment.materialId];
    const id = uid("slot");
    const seconds = segment.duration / US;
    project.materials[id] = {
      id,
      kind: material.kind,
      name: `Clip ${list.length + 1}`,
      placeholder: true,
      width: material.width || project.canvas.width,
      height: material.height || project.canvas.height,
      ...(material.kind === "video" ? { duration: Math.round(segment.duration * (segment.speed || 1)), hasAudio: false } : {}),
    };
    segment.materialId = id;
    segment.sourceStart = 0;
    for (const field of MEDIA_FIELDS) delete segment[field];
    list.push({ id, segmentId: segment.id, label: `Clip ${list.length + 1}`, kind: material.kind, seconds, start: segment.start });
  }
  pruneMaterials(project);
  for (const material of Object.values(project.materials)) {
    delete material.proxyPath;
    delete material.imported;
    delete material.addedAt;
    delete material.favorite;
  }
  return {
    format: "openedit-template",
    version: 1,
    id: uid("tpl"),
    name: String(name).trim() || "Template",
    createdAt: now,
    thumbnail,
    duration: projectDuration(project),
    project,
    slots: list,
    texts: textsOf(project),
  };
}

export function isTemplate(value) {
  return Boolean(value && value.format === "openedit-template" && value.project && Array.isArray(value.slots) && Array.isArray(value.texts));
}

// Fits the slot's clip to the media put into it: keeps the clip's length on
// the timeline and, when the video is too short, slows it to last that long.
function fitSegment(segment, media, start = 0) {
  for (const field of MEDIA_FIELDS) delete segment[field];
  if (media.kind !== "video" || !media.duration) {
    segment.sourceStart = 0;
    segment.speed = 1;
    segment.speedCurve = null;
    segment.reverse = false;
    return;
  }
  const need = Math.round(segment.duration * (segment.speed || 1));
  if (need > media.duration) {
    segment.sourceStart = 0;
    segment.speed = media.duration / segment.duration;
  } else {
    segment.sourceStart = Math.max(0, Math.min(Math.round(start), media.duration - need));
  }
}

// fills: { slotId: { kind, path, duration?, width, height, ..., sourceStart? } }
// texts: { textKey: value }. placeholder(slot) → material fields for a slot
// left empty (otherwise an unfilled slot is an error).
export function applyTemplate(template, { fills = {}, texts = {}, name = null, placeholder = null } = {}) {
  if (!isTemplate(template)) throw new Error("This is not an Openedit template.");
  const project = structuredClone(template.project);
  const fresh = createProject({ name: name || template.name, fps: project.fps });
  project.id = fresh.id;
  project.name = fresh.name;
  project.createdAt = fresh.createdAt;
  project.updatedAt = fresh.updatedAt;

  for (const slot of template.slots) {
    const fill = fills[slot.id] || placeholder?.(slot);
    if (!fill) throw new Error(`${slot.label} has no media yet.`);
    if (!MEDIA.has(fill.kind)) throw new Error(`${slot.label} needs a video or a photo.`);
    const { sourceStart = 0, id: _id, ...fields } = fill;
    const id = uid("mat");
    project.materials[id] = { ...structuredClone(fields), id, name: fields.name || slot.label, imported: true, addedAt: Date.now() };
    delete project.materials[slot.id];
    for (const segment of segmentsOf(project)) {
      if (segment.materialId !== slot.id) continue;
      segment.materialId = id;
      fitSegment(segment, fields, sourceStart);
    }
  }

  const byId = new Map(segmentsOf(project).map((s) => [s.id, s]));
  for (const text of template.texts) {
    const value = texts[text.key];
    if (value == null || value === text.value) continue;
    if (text.field) {
      const material = project.materials[text.materialId];
      if (material?.template) material.template = { ...material.template, fields: { ...material.template.fields, [text.field]: value } };
      continue;
    }
    const segment = byId.get(text.segmentId);
    const material = segment && project.materials[segment.materialId];
    if (!material) continue;
    // Word timings belong to the old words.
    delete segment.words;
    if (segment.text != null) segment.text = value;
    else project.materials[material.id] = { ...material, text: value, name: value.slice(0, 30) };
  }
  return normalizeProject(project);
}
