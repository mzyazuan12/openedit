// Editor state. The project is an immutable value; every edit goes through
// `commit`, which records an undo step and schedules an autosave.

import { create } from "zustand";
import { createProject, createMaterial, normalizeProject, findSegment, US, projectDuration } from "../engine/project.js";
import * as ops from "../engine/ops.js";
import { History } from "../engine/history.js";
import { applyLinkage } from "../engine/linkage.js";
import { bridge } from "./bridge.js";
import { getSettings } from "./settings/settingsStore.js";
import { autosaveDelayMs, imageDurationUs } from "./settings/defaults.js";

let history = new History(createProject());
let saveTimer = null;
const IDENTITY = { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, flipH: false, flipV: false };

export const useEditor = create((set, get) => ({
  screen: "home",          // home | editor
  project: history.present,
  canUndo: false,
  canRedo: false,
  selection: [],           // segment ids
  time: 0,                 // playhead (µs)
  playing: false,
  zoom: 80,                // timeline pixels per second
  leftTab: "media",        // material panel tab
  leftSub: null,           // sub-category inside the tab
  inspectorTab: null,      // tab inside the right panel
  inspectorSub: null,      // sub-tab of its Video tab
  snapping: true,
  linkage: true,           // move attached text/stickers with the main clip
  previewAxis: false,      // the skimming preview line
  mainMagnet: true,
  tool: "select",          // select | split (mouse split)
  range: null,             // { start, end } export/selection range (I / O)
  safeArea: "none",        // player overlay: none | tiktok | reels | shorts
  toast: null,
  saving: false,
  mediaInfo: {},           // materialId → { thumbnails, waveform }
  exportOpen: false,
  recorder: false,         // the floating voiceover window
  dialogs: {},

  // ---------------------------------------------------------------- projects
  newProject(options = {}) {
    if (get().screen === "editor") get().saveNow(); // keep the last edits of the open one
    const project = createProject({ name: options.name || defaultName(), ratio: options.ratio || "16:9", fps: options.fps || getSettings().defaultFps });
    history = new History(project);
    set({ screen: "editor", project, selection: [], time: 0, canUndo: false, canRedo: false });
    get().saveSoon(0);
  },

  async openProject(id) {
    const loaded = await bridge.project.load(id);
    if (!loaded) return get().showToast("That project could not be opened.");
    const project = normalizeProject(loaded);
    history = new History(project);
    set({ screen: "editor", project, selection: [], time: 0, canUndo: false, canRedo: false });
  },

  closeProject() {
    get().saveSoon(0);
    set({ screen: "home", selection: [] });
  },

  // Saves after the auto save interval. Edits made while a save is already
  // waiting join it, so steady work is still saved on time.
  saveSoon(delay = null) {
    if (delay === null && saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => get().saveNow(), delay ?? autosaveDelayMs(getSettings()));
  },

  savePending: () => saveTimer !== null,

  async saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    const { project } = get();
    set({ saving: true });
    try {
      const coverDataUrl = window.__openeditSnapshot ? window.__openeditSnapshot() : null;
      await bridge.project.save(project, { coverDataUrl });
    } catch (error) {
      get().showToast(`Could not save: ${error.message}`);
    }
    set({ saving: false });
  },

  // ------------------------------------------------------------------ edits
  commit(next, { mergeKey = null, label = "", select, base = null } = {}) {
    if (!next || next === get().project) return;
    if (get().linkage) next = applyLinkage(base || get().project, next);
    history.push(next, { mergeKey, label });
    const state = { project: next, canUndo: history.canUndo, canRedo: history.canRedo };
    if (select !== undefined) state.selection = select;
    else state.selection = get().selection.filter((id) => findSegment(next, id));
    set(state);
    get().saveSoon();
  },

  // Updates without an undo step (e.g. media info arriving).
  replace(next) {
    history.replace(next);
    set({ project: next });
    get().saveSoon();
  },

  undo() {
    const project = history.undo();
    set({ project, canUndo: history.canUndo, canRedo: history.canRedo, selection: get().selection.filter((id) => findSegment(project, id)) });
    get().saveSoon();
  },

  redo() {
    const project = history.redo();
    set({ project, canUndo: history.canUndo, canRedo: history.canRedo, selection: get().selection.filter((id) => findSegment(project, id)) });
    get().saveSoon();
  },

  // ------------------------------------------------------------------ media
  // Import files by path (drag and drop from Finder, automation).
  async importPaths(paths) {
    const all = await Promise.all(paths.map((p) => bridge.media.probe(p).catch((e) => ({ path: p, name: p.split("/").pop(), error: e.message }))));
    return get().importMedia(all);
  },

  async importMedia(given = null) {
    const all = given || (await bridge.media.import());
    if (!all?.length) return [];
    const failed = all.filter((f) => f.error);
    if (failed.length) get().showToast(`Couldn't import ${failed.map((f) => f.name || f.path).join(", ")}: ${failed[0].error}`);
    const files = all.filter((f) => !f.error);
    let project = get().project;
    const added = [];
    for (const file of files) {
      const material = createMaterial(file.kind, { ...file, name: file.name || file.path.split("/").pop(), imported: true, addedAt: Date.now() });
      project = ops.addMaterial(project, material);
      added.push(material);
    }
    get().commit(project, { label: "Import" });
    for (const material of added) get().loadMediaInfo(material);
    return added;
  },

  async loadMediaInfo(material) {
    if (!bridge.isNative || !material.path) return;
    try {
      if (material.kind === "video" && material.needsProxy) {
        const proxy = await bridge.media.proxy(material.path);
        if (proxy?.path && proxy.path !== material.path) get().replace(ops.updateMaterial(get().project, material.id, { proxyPath: proxy.path }));
      }
      const [thumbnails, waveform] = await Promise.all([
        material.kind === "video" || material.kind === "image" ? bridge.media.thumbnails(material.path, { count: 12, height: 64 }) : null,
        material.kind === "audio" || (material.kind === "video" && material.hasAudio) ? bridge.media.waveform(material.path, { peaksPerSecond: 40 }) : null,
      ]);
      set({ mediaInfo: { ...get().mediaInfo, [material.id]: { thumbnails: thumbnails || [], waveform } } });
    } catch (error) {
      console.warn("media info", error);
    }
  },

  addToTimeline(materialId, options = {}) {
    const { project, time } = get();
    const material = project.materials[materialId];
    if (!material) return null;
    const at = options.at ?? (material.kind === "video" || material.kind === "image" ? null : time);
    const still = material.kind === "image" && !options.duration ? { duration: imageDurationUs(getSettings(), project.fps) } : {};
    const result = ops.addClip(project, materialId, { ...still, ...options, at });
    get().commit(result.project, { label: "Add clip", select: [result.segmentId] });
    return result.segmentId;
  },

  // Adds a generated material (text, sticker, effect, filter, adjust, audio
  // from TTS) and places it at the playhead.
  addGenerated(kind, fields, { duration = 3 * US, at = null, overlay = false, transform = null } = {}) {
    const material = createMaterial(kind, fields);
    const project = ops.addMaterial(get().project, material);
    const result = ops.addClip(project, material.id, { at: at ?? get().time, duration, overlay, fields: transform ? { transform: { ...IDENTITY, ...transform } } : {} });
    get().commit(result.project, { label: `Add ${kind}`, select: [result.segmentId] });
    return result.segmentId;
  },

  // --------------------------------------------------------------- timeline
  select(ids, { add = false } = {}) {
    const list = Array.isArray(ids) ? ids : [ids];
    set({ selection: add ? [...new Set([...get().selection, ...list])] : list });
  },

  split() {
    const { project, time, selection } = get();
    get().commit(ops.splitAt(project, time, selection.length ? selection : null), { label: "Split" });
  },

  deleteSelection() {
    const { project, selection } = get();
    if (!selection.length) return;
    get().commit(ops.deleteSegments(project, selection), { label: "Delete", select: [] });
  },

  // Keep left / keep right of the playhead (CapCut "Delete left/right").
  trimToPlayhead(side) {
    const { project, time, selection } = get();
    const id = selection[0];
    const found = id && findSegment(project, id);
    if (!found) return;
    get().commit(ops.trimSegment(project, id, side === "left" ? "left" : "right", time), { label: "Trim" });
  },

  update(segmentId, patch, mergeKey = null) {
    get().commit(ops.updateSegment(get().project, segmentId, patch), { mergeKey: mergeKey ? `${segmentId}:${mergeKey}` : null });
  },

  updateSelected(patch, mergeKey = null) {
    let project = get().project;
    for (const id of get().selection) project = ops.updateSegment(project, id, patch);
    get().commit(project, { mergeKey: mergeKey ? `sel:${mergeKey}` : null });
  },

  updateMaterial(materialId, patch, mergeKey = null) {
    get().commit(ops.updateMaterial(get().project, materialId, patch), { mergeKey: mergeKey ? `${materialId}:${mergeKey}` : null });
  },

  setTime(time) {
    const end = projectDuration(get().project);
    set({ time: Math.max(0, Math.min(Math.round(time), end)) });
  },

  setZoom(zoom) {
    set({ zoom: Math.max(2, Math.min(2000, zoom)) });
  },

  showToast(message) {
    set({ toast: { message, at: Date.now() } });
    setTimeout(() => {
      if (get().toast?.message === message) set({ toast: null });
    }, 3200);
  },

  set(partial) {
    set(partial);
  },
}));

function defaultName() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

export const ops_ = ops;
