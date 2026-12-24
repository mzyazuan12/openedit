// Timeline commands, shared by the keyboard, the toolbar and the menus.

import { useEditor } from "../store.js";
import { hub } from "../hub.js";
import { bridge } from "../bridge.js";
import { US, findSegment, mainTrack, projectDuration, segmentEnd, frameDuration } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { setKey, hasKeyAt, animatedValue } from "../../engine/keyframes.js";
import { curveSpeedAt, hasCurve } from "../../engine/resolve.js";
import { seek } from "./transport.js";
import { useTimelineUI } from "./ui.js";
import { toggleReverse } from "../videotools/apply.js";
import { animatedPaths, LEFT } from "./geometry.js";

const state = () => useEditor.getState();
const found = (id) => (id ? findSegment(state().project, id) : null);

export function toast(message) {
  state().showToast(message);
}

function commit(next, label, select) {
  if (!next || next === state().project) return false;
  state().commit(next, select === undefined ? { label } : { label, select });
  return true;
}

function selected() {
  const { project, selection } = state();
  return selection.map((id) => findSegment(project, id)).filter(Boolean);
}

// The clip a single-clip command works on: the first selected one.
export function primary() {
  return found(state().selection[0]);
}

export function materialOf(item) {
  return item && state().project.materials[item.segment.materialId];
}

function underPlayhead(item) {
  const { time } = state();
  return item && time >= item.segment.start && time < segmentEnd(item.segment);
}

export function selectClips(ids) {
  state().select(ids.length ? ops.expandSelection(state().project, ids) : []);
}

export function selectAll() {
  state().select(state().project.tracks.flatMap((t) => t.segments.map((s) => s.id)));
}

// Every clip on one side of `time` (the "select left/right" tools).
export function selectSide(time, side) {
  const ids = state().project.tracks
    .filter((t) => !t.locked)
    .flatMap((t) => t.segments.filter((s) => (side === "left" ? s.start < time : segmentEnd(s) > time)).map((s) => s.id));
  selectClips(ids);
}

// ------------------------------------------------------------------ editing

export function split() {
  const { project, time, selection } = state();
  const targets = ops.splitTargets(project, time, selection);
  if (targets.length) commit(ops.splitAt(project, time, targets), "Split");
}

export function splitAll() {
  const { project, time } = state();
  commit(ops.splitAt(project, time), "Split all");
}

export function deleteSide(side) {
  const { project, time, selection } = state();
  const result = ops.deleteSide(project, selection, time, side);
  if (!commit(result.project, side === "left" ? "Delete left" : "Delete right")) return;
  seek(result.time);
}

export function deleteSelection() {
  const { project, selection } = state();
  if (selection.length) commit(ops.deleteSegments(project, selection), "Delete", []);
}

export function freeze() {
  const { project, time, selection } = state();
  let target = primary();
  if (!underPlayhead(target)) target = null;
  if (!target) {
    const id = ops.splitTargets(project, time, selection)[0];
    target = found(id);
  }
  if (!target || materialOf(target)?.kind !== "video") return;
  commit(ops.freezeFrame(project, target.segment.id, time), "Freeze");
}

export function reverse() {
  // Videos are reversed into a new file, which plays back smoothly.
  const clips = selected().filter((f) => materialOf(f)?.kind === "video" && !f.track.locked);
  if (bridge.videoTools && clips.length) return void clips.forEach((f) => toggleReverse(f.segment.id));
  const videos = selected().filter((f) => materialOf(f)?.kind === "video" || materialOf(f)?.kind === "compound");
  if (!videos.length) return;
  const value = !videos[0].segment.reverse;
  let next = state().project;
  for (const { segment } of videos) {
    for (const id of ops.expandSelection(next, [segment.id], { groups: false })) next = ops.updateSegment(next, id, { reverse: value });
  }
  commit(next, "Reverse");
}

function visualSelection() {
  return selected().filter((f) => f.segment.transform && f.track.kind !== "audio" && !f.track.locked);
}

export function mirror() {
  let next = state().project;
  for (const { segment } of visualSelection()) next = ops.updateSegment(next, segment.id, { transform: { flipH: !segment.transform.flipH } });
  commit(next, "Mirror");
}

export function rotate() {
  let next = state().project;
  for (const { segment } of visualSelection()) next = ops.updateSegment(next, segment.id, { transform: { rotation: ((segment.transform.rotation || 0) + 90) % 360 } });
  commit(next, "Rotate");
}

export function crop() {
  const item = primary();
  if (item?.segment.crop) useEditor.setState({ inspectorTab: "video", dialogs: { crop: item.segment.id } });
}

export function duplicate() {
  const { project, selection } = state();
  const result = ops.duplicateSegments(project, selection);
  if (result.ids.length) commit(result.project, "Duplicate", result.ids);
}

export function group() {
  const { project, selection } = state();
  commit(ops.groupSegments(project, selection), "Group");
}

export function ungroup() {
  const { project, selection } = state();
  commit(ops.ungroupSegments(project, selection), "Ungroup");
}

export function toggleDisabled() {
  const { project, selection } = state();
  commit(ops.toggleDisabled(project, selection), "Hide clip");
}

export function setColor(color) {
  const { project, selection } = state();
  commit(ops.setClipColor(project, selection, color), "Clip colour");
}

export function detachAudio() {
  let next = state().project;
  for (const id of state().selection) next = ops.detachAudio(next, id);
  commit(next, "Separate audio");
}

export function restoreAudio() {
  let next = state().project;
  for (const id of state().selection) next = ops.restoreAudio(next, id);
  commit(next, "Restore audio");
}

export function unlink() {
  const { project, selection } = state();
  commit(ops.unlinkSegments(project, selection), "Unlink");
}

export function link() {
  const { project, selection } = state();
  commit(ops.linkSegments(project, selection), "Link");
}

// What Cmd+Shift+L does with the selection: separate, unlink or link.
export function videoAudioAction() {
  const { project, selection } = state();
  const items = selected();
  if (!items.length) return null;
  if (items.some((f) => f.segment.linkId)) return { label: "Unlink video and audio", run: unlink };
  if (ops.canLink(project, selection)) return { label: "Link video and audio", run: link };
  if (items.some((f) => f.segment.audioDetached)) return { label: "Restore audio", run: restoreAudio };
  if (selection.some((id) => ops.canDetachAudio(project, id))) return { label: "Separate audio", run: detachAudio };
  return null;
}

export function toggleMagnet() {
  const { project } = state();
  const on = !ops.magnetOn(project);
  if (on && mainTrack(project).locked) return toast("Main track is locked. Couldn't turn on main track magnet.");
  commit(ops.setMainMagnet(project, on), "Main track magnet");
  useEditor.setState({ mainMagnet: on });
}

// ----------------------------------------------------------------- compound

export function createCompound() {
  const { project, selection } = state();
  const result = ops.createCompound(project, selection);
  if (result.segmentId) commit(result.project, "Create compound clip", [result.segmentId]);
}

export function breakCompound() {
  const item = primary();
  if (!item) return;
  const result = ops.breakCompound(state().project, item.segment.id);
  if (result.ids.length) commit(result.project, "Undo compound clip", result.ids);
}

export function openCompound(id = primary()?.segment.id) {
  if (!id || !ops.isCompoundSegment(state().project, id)) return;
  commit(ops.openCompound(state().project, id), "Open compound clip", []);
  useEditor.setState({ range: null });
  seek(0);
}

export function closeCompound() {
  if (commit(ops.closeCompound(state().project), "Close compound clip", [])) {
    useEditor.setState({ range: null });
    seek(state().time);
  }
}

// --------------------------------------------------------------- clipboard

let clipboard = [];
let attributeClipboard = null;
const ATTRIBUTE_KEYS = ["transform", "opacity", "blend", "adjust", "filter", "effects", "mask", "chroma", "animations", "speed", "speedCurve", "volume", "fadeIn", "fadeOut", "voiceEffect", "background"];

export function hasClipboard() {
  return clipboard.length > 0;
}

export function hasAttributeClipboard() {
  return Boolean(attributeClipboard);
}

// A material and everything a compound material refers to.
function materialsFor(project, materialId, out = {}) {
  const material = project.materials[materialId];
  if (!material || out[materialId]) return out;
  out[materialId] = material;
  for (const track of material.timeline?.tracks || []) for (const s of track.segments) materialsFor(project, s.materialId, out);
  return out;
}

export function copy() {
  const { project, selection } = state();
  const items = ops.expandSelection(project, selection, { groups: false }).map((id) => findSegment(project, id)).filter(Boolean);
  if (!items.length) return;
  clipboard = items.map((f) => structuredClone({ trackKind: f.track.kind, main: f.track.main, segment: f.segment, materials: materialsFor(project, f.segment.materialId) }));
  clipboard.sort((a, b) => a.segment.start - b.segment.start);
}

export function cut() {
  copy();
  deleteSelection();
}

export function paste() {
  if (!clipboard.length) return;
  const { time } = state();
  let project = state().project;
  const ids = [];
  const base = clipboard[0].segment.start;
  const links = new Map();
  const groups = new Map();
  const renamed = (map, key) => map.get(key) || map.set(key, `${key.split(".")[0]}_${Math.random().toString(36).slice(2, 7)}`).get(key);
  let mainAt = time;
  try {
    for (const item of clipboard) {
      for (const material of Object.values(item.materials)) if (!project.materials[material.id]) project = ops.addMaterial(project, material);
      const { id, start, materialId, ...rest } = structuredClone(item.segment);
      if (rest.linkId) rest.linkId = renamed(links, rest.linkId);
      if (rest.groupId) rest.groupId = renamed(groups, rest.groupId);
      if (rest.transition) rest.transition = null;
      const at = item.main ? mainAt : time + (start - base);
      const result = ops.addClip(project, materialId, { at, duration: rest.duration, overlay: !item.main && item.trackKind === "video", fields: rest });
      project = result.project;
      ids.push(result.segmentId);
      if (item.main) {
        const placed = findSegment(project, result.segmentId).segment;
        mainAt = segmentEnd(placed);
      }
    }
  } catch (error) {
    toast(error.message);
  }
  commit(project, "Paste", ids);
}

export function copyAttributes() {
  const item = primary();
  if (!item) return;
  attributeClipboard = Object.fromEntries(ATTRIBUTE_KEYS.filter((k) => k in item.segment).map((k) => [k, structuredClone(item.segment[k])]));
  toast("Attributes copied");
}

export function pasteAttributes() {
  if (!attributeClipboard) return;
  let project = state().project;
  for (const id of state().selection) {
    const item = findSegment(project, id);
    if (!item) continue;
    const still = project.materials[item.segment.materialId]?.kind === "image";
    const patch = Object.fromEntries(Object.entries(attributeClipboard).filter(([k]) => k in item.segment));
    const { speed, speedCurve } = patch;
    delete patch.speed;
    delete patch.speedCurve;
    if (!still && speedCurve) project = ops.setSpeedCurve(project, id, speedCurve);
    else if (!still && speed != null && speed !== (item.segment.speed || 1)) project = ops.setSpeed(project, id, speed);
    project = ops.updateSegment(project, id, patch);
  }
  commit(project, "Paste attributes");
}

// ------------------------------------------------------- markers and range

export function addMarker({ otherColor = false, time = state().time } = {}) {
  const { project } = state();
  const existing = project.markers.find((m) => Math.abs(m.time - time) < frameDuration(project) / 2);
  if (existing) return useTimelineUI.getState().openDialog({ type: "marker", id: existing.id });
  const color = otherColor ? ops.MARKER_COLORS[1 + (project.markers.length % (ops.MARKER_COLORS.length - 1))] : ops.MARKER_COLORS[0];
  commit(ops.addMarker(project, time, "", color), "Marker");
}

export function jumpMarker(direction) {
  const { project, time } = state();
  const times = project.markers.map((m) => m.time);
  const next = direction > 0 ? times.find((t) => t > time + 1) : times.filter((t) => t < time - 1).pop();
  if (next != null) seek(next);
}

export function jumpCut(direction) {
  const { project, time } = state();
  const cuts = ops.cutPoints(project);
  const next = direction > 0 ? cuts.find((t) => t > time + 1) ?? projectDuration(project) : cuts.filter((t) => t < time - 1).pop() ?? 0;
  seek(next);
}

export function step(frames) {
  seek(state().time + frames * frameDuration(state().project));
}

// I / O. An in point past the out point drops the out point, and vice versa.
export function setRangeEdge(edge, time = state().time) {
  const range = { ...(state().range || {}) };
  range[edge] = time;
  if (edge === "start" && range.end != null && range.end <= time) delete range.end;
  if (edge === "end" && range.start != null && range.start >= time) delete range.start;
  useEditor.setState({ range });
}

export function rangeFromSelection() {
  const range = ops.rangeOfSegments(state().project, state().selection);
  if (range) useEditor.setState({ range });
}

export function cancelRange() {
  useEditor.setState({ range: null });
}

export function exportSelected() {
  const range = ops.rangeOfSegments(state().project, state().selection);
  if (range) useEditor.setState({ range, exportOpen: true });
}

export function revealFile() {
  const material = materialOf(primary());
  if (material?.path && !material.url) bridge.app?.reveal(material.path);
}

// ---------------------------------------------------------------- keyframes

export function toggleKeyframePanel() {
  for (const id of state().selection) useTimelineUI.getState().toggleExpanded(id);
}

// Shift+Alt+K: a key for position, size, rotation and opacity at the playhead
// (volume for sound).
export function addBasicKeyframe() {
  const { time } = state();
  const item = primary();
  if (!item || !underPlayhead(item)) return;
  const { segment, track } = item;
  const local = time - segment.start;
  const paths = track.kind === "audio" ? ["volume"] : segment.transform ? ["transform.x", "transform.y", "transform.scale", "transform.rotation", "opacity"] : animatedPaths(segment);
  if (!paths.length) return;
  let keyframes = segment.keyframes;
  for (const path of paths) if (!hasKeyAt(keyframes, path, local)) keyframes = setKey(keyframes, path, local, animatedValue(segment, path, local));
  state().update(segment.id, { keyframes });
}

// Shift+B: a new speed point on the curve under the playhead.
export function addSpeedPoint() {
  const { time, project } = state();
  const item = primary();
  if (!item || !underPlayhead(item) || !hasCurve(item.segment)) return;
  const x = (time - item.segment.start) / item.segment.duration;
  const curve = item.segment.speedCurve;
  if (curve.some((p) => Math.abs(p.t - x) < 0.03)) return toast("Spacing is too short to add speed control point");
  const next = [...curve, { t: x, v: curveSpeedAt(curve, x) }].sort((a, b) => a.t - b.t);
  commit(ops.setSpeedCurve(project, item.segment.id, next), "Speed point");
}

// --------------------------------------------------------------------- view

export function zoomFit() {
  hub.fitTimeline?.();
}

export function fitZoom(width, project) {
  return Math.max(2, (width - LEFT - 40) / Math.max(1, projectDuration(project) / US));
}
