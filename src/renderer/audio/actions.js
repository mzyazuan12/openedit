// Audio edits that need analysis or a processed file: noise reduction, voice
// isolation, stem separation, extracting audio, beats and ducking. Each reads
// the store again after waiting, so edits made meanwhile are kept.

import { useEditor } from "../store.js";
import { bridge, mediaUrl } from "../bridge.js";
import * as ops from "../../engine/ops.js";
import { createMaterial, findSegment } from "../../engine/project.js";
import { decodeUrl, mono } from "../../engine/audio/analysis.js";
import { detectSpeech } from "../../engine/audio/vad.js";
import { duckPatch, unduckPatch, sourceRangesToTimeline } from "../../engine/audio/ducking.js";
import { beatsForSegment } from "../../engine/audio/beats.js";
import { isAudible, audioSourceOf } from "../../engine/audiomix.js";
import { useJobs } from "./jobs.js";

const WHOLE_FILE_LIMIT = 10 * 60 * 1_000_000;

const store = () => useEditor.getState();
const jobs = () => useJobs.getState();

function lookup(segmentId) {
  const { project } = store();
  const found = findSegment(project, segmentId);
  if (!found) return null;
  return { ...found, project, material: project.materials[found.segment.materialId] };
}

export const hasFile = (material) => Boolean(material?.path) && !/^(data|blob):/.test(material.path);
export const sourceSpanOf = (segment) => Math.round(segment.duration * (segment.speed || 1));

async function runJob(key, label, work) {
  jobs().start(key, label);
  const off = bridge.ai?.onProgress?.((p) => (p.task === "audio" || p.task === "beats") && jobs().update(key, { progress: p.progress }));
  try {
    const result = await work();
    jobs().done(key);
    return result;
  } catch (error) {
    jobs().fail(key, error.message);
    store().showToast(error.message);
    return null;
  } finally {
    off?.();
  }
}

// ---------------------------------------------------- noise reduction, isolate
// Enhance voice shapes the sound live. Its compressor also lifts quiet noise,
// so the noise is taken out of the clip first.
export async function setEnhance(segmentId, on) {
  store().update(segmentId, { enhanceVoice: on ? { intensity: 50 } : null });
  await setAudioProcess(segmentId, { enhance: on });
}

// patch: { denoise?: boolean, enhance?: boolean, isolate?: "vocals" | "instrumental" | null }
export async function setAudioProcess(segmentId, patch) {
  const found = lookup(segmentId);
  if (!found) return;
  const { segment, material } = found;
  const settings = { denoise: false, isolate: null, ...(segment.audioProcess || {}), ...patch };
  const group = Object.keys(patch)[0];
  const tasks = [settings.isolate, (settings.denoise || settings.enhance) && "denoise"].filter(Boolean);
  if (!tasks.length) {
    if (!segment.audioProcess && !segment.audioOverride) return;
    store().update(segmentId, { audioProcess: settings, audioOverride: null });
    return;
  }
  if (!bridge.ai) return store().showToast("This needs the desktop app.");
  if (!hasFile(material)) return store().showToast("This clip has no media file to process.");
  const whole = material.duration && material.duration <= WHOLE_FILE_LIMIT;
  const from = whole ? 0 : segment.sourceStart;
  const override = await runJob(`${segmentId}:${group}`, group === "isolate" ? "Isolating voice" : "Reducing noise", async () => {
    let file = material.path;
    let start = from;
    let duration = whole ? 0 : sourceSpanOf(segment);
    let result = null;
    for (const task of tasks) {
      result = await bridge.ai.processAudio({ task, path: file, start, duration });
      file = result.path;
      start = 0;
      duration = 0;
    }
    return { path: result.path, from, duration: result.duration, task: tasks.join("+") };
  });
  if (!override || !lookup(segmentId)) return;
  store().update(segmentId, { audioProcess: settings, audioOverride: override });
}

// ---------------------------------------------------------------- separation
export const STEMS = [["vocals", "Vocals"], ["instrumental", "Instrumental"]];

export async function separateStems(segmentId, stems, keepRemaining) {
  const found = lookup(segmentId);
  if (!found || !stems.length) return;
  const { segment, material } = found;
  if (!bridge.ai) return store().showToast("This needs the desktop app.");
  if (!hasFile(material)) return store().showToast("This clip has no media file to process.");
  const wanted = keepRemaining ? STEMS.map(([id]) => id) : stems;
  const results = await runJob(`${segmentId}:separate`, "Separating audio", async () => {
    const out = [];
    for (const task of wanted) out.push([task, await bridge.ai.processAudio({ task, path: material.path, start: segment.sourceStart, duration: sourceSpanOf(segment) })]);
    return out;
  });
  if (!results || !lookup(segmentId)) return;
  let { project } = store();
  const clipIds = [];
  for (const [task, result] of results) {
    const name = `${material.name} (${STEMS.find(([id]) => id === task)[1].toLowerCase()})`;
    const stem = createMaterial("audio", { name, path: result.path, duration: result.duration, imported: true, addedAt: Date.now() });
    project = ops.addMaterial(project, stem);
    const added = ops.addClip(project, stem.id, { at: segment.start, duration: segment.duration, fields: { speed: segment.speed, keepPitch: segment.keepPitch, volume: segment.volume, sourceStart: 0 } });
    project = added.project;
    clipIds.push(added.segmentId);
  }
  project = ops.updateSegment(project, segmentId, { audioDetached: true, separated: { clipIds, wasDetached: Boolean(segment.audioDetached) } });
  store().commit(project, { label: "Separate audio", select: [segmentId] });
}

export function resetSeparation(segmentId) {
  const found = lookup(segmentId);
  if (!found?.segment.separated) return;
  const { clipIds, wasDetached } = found.segment.separated;
  let project = ops.deleteSegments(found.project, clipIds);
  project = ops.updateSegment(project, segmentId, { audioDetached: wasDetached, separated: null });
  store().commit(project, { label: "Restore original audio" });
}

// ---------------------------------------------------------------- extract
// Puts the clip's sound on its own audio track and silences the clip.
export async function extractAudio(segmentId) {
  const found = lookup(segmentId);
  if (!found || found.material?.kind !== "video" || found.material.hasAudio === false) return;
  const { segment, material } = found;
  let source = { path: material.path, url: material.url, duration: material.duration, sourceStart: segment.sourceStart };
  if (bridge.audio?.extract && hasFile(material)) {
    const result = await runJob(`${segmentId}:extract`, "Extracting audio", () => bridge.audio.extract({ path: material.path }));
    if (!result) return;
    source = { path: result.path, url: null, duration: result.duration, sourceStart: segment.sourceStart };
  }
  if (!lookup(segmentId)) return;
  const audio = createMaterial("audio", { name: `${material.name} (audio)`, path: source.path, url: source.url || undefined, duration: source.duration, imported: true, addedAt: Date.now() });
  let project = ops.addMaterial(store().project, audio);
  const fields = {};
  for (const key of ["speed", "speedCurve", "reverse", "keepPitch", "volume", "fadeIn", "fadeOut", "fadeInShape", "fadeOutShape", "keyframes", "voiceEffect", "pitch", "enhanceVoice", "channelFill", "normalize", "audioProcess", "audioOverride"]) {
    if (segment[key] !== undefined) fields[key] = structuredClone(segment[key]);
  }
  fields.sourceStart = source.sourceStart;
  if (fields.keyframes) fields.keyframes = fields.keyframes.volume ? { volume: fields.keyframes.volume } : {};
  project = ops.addClip(project, audio.id, { at: segment.start, duration: segment.duration, fields }).project;
  project = ops.updateSegment(project, segmentId, { audioDetached: true });
  store().commit(project, { label: "Extract audio", select: [segmentId] });
  store().loadMediaInfo(audio);
}

export function recoverAudio(segmentId) {
  if (lookup(segmentId)?.segment.separated) resetSeparation(segmentId);
  store().update(segmentId, { audioDetached: false });
}

// ---------------------------------------------------------------- beats
// level 1 = "Beat 1" (every beat found), 2 = "Beat 2" (the denser setting).
export async function autoBeats(segmentId, level = 1) {
  const found = lookup(segmentId);
  if (!found) return;
  const { segment, material } = found;
  if (!bridge.ai) return store().showToast("Auto beat needs the desktop app.");
  if (!hasFile(material)) return store().showToast("This clip has no media file to analyse.");
  const result = await runJob(`${segmentId}:beats`, "Finding beats", () => bridge.ai.beats({ path: material.path, level }));
  const now = lookup(segmentId);
  if (!result || !now) return;
  const beats = beatsForSegment(now.segment, result.beats);
  store().update(segmentId, { beats, beatLevel: level });
  store().showToast(`Marked ${beats.length} beats.`);
}

// ---------------------------------------------------------------- ducking
const speech = new Map(); // url|from|to → ranges in µs of source time

async function speechIn(project, material, segment) {
  const source = audioSourceOf(material, segment, mediaUrl);
  const from = segment.sourceStart - source.offsetUs;
  const to = from + sourceSpanOf(segment);
  const key = `${source.url}|${from}|${to}`;
  if (!speech.has(key)) {
    const audio = await decodeUrl(source.url, 16000, source.path);
    if (!audio) return [];
    const slice = mono(audio.channels).subarray(Math.max(0, Math.round((from / 1e6) * audio.sampleRate)), Math.max(0, Math.round((to / 1e6) * audio.sampleRate)));
    speech.set(key, detectSpeech(slice, audio.sampleRate).map((r) => ({ start: r.start + Math.max(0, from), end: r.end + Math.max(0, from) })));
  }
  return speech.get(key).map((r) => ({ start: r.start + source.offsetUs, end: r.end + source.offsetUs }));
}

// Lowers this clip while anything else (other than music and sound effects)
// is speaking.
export async function applyDucking(segmentId, amountDb = -12) {
  const found = lookup(segmentId);
  if (!found) return;
  const ranges = await runJob(`${segmentId}:duck`, "Finding speech", async () => {
    const out = [];
    const { project } = store();
    for (const track of project.tracks) {
      if (track.muted) continue;
      for (const other of track.segments) {
        const material = project.materials[other.materialId];
        if (other.id === segmentId || !isAudible(material, other) || material.music || material.sfx || other.ducking) continue;
        out.push(...sourceRangesToTimeline(other, await speechIn(project, material, other)));
      }
    }
    return out;
  });
  const now = lookup(segmentId);
  if (!ranges || !now) return;
  const patch = duckPatch(now.segment, ranges, { amountDb });
  if (!patch) {
    store().showToast("No speech found under this clip.");
    return;
  }
  store().update(segmentId, patch, "duck");
}

export function removeDucking(segmentId) {
  const found = lookup(segmentId);
  const patch = found && unduckPatch(found.segment);
  if (patch) store().update(segmentId, patch);
}

// ---------------------------------------------------------------- apply to all
export function applyVoiceToAll(segmentId) {
  const found = lookup(segmentId);
  if (!found) return;
  const { voiceEffect, pitch } = found.segment;
  let { project } = store();
  for (const track of project.tracks) {
    for (const segment of track.segments) {
      if (segment.id === segmentId || !isAudible(project.materials[segment.materialId], segment)) continue;
      project = ops.updateSegment(project, segment.id, { voiceEffect: voiceEffect ? { ...voiceEffect, params: { ...(voiceEffect.params || {}) } } : null, pitch: pitch || 0 });
    }
  }
  store().commit(project, { label: "Apply to all" });
}
