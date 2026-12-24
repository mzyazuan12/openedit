// Video processing as a swapped-in media file (the same flow as remove
// background): the clip points at the processed copy and remembers the
// original, so every step can be changed or switched off later.

import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import * as ops from "../../engine/ops.js";
import { createMaterial, findSegment } from "../../engine/project.js";
import { useJobs } from "../audio/jobs.js";

export const SPEC_KEYS = ["deflicker", "denoise", "stabilize", "reverse", "flow", "smooth", "quality", "superRes"];

export const jobKey = (segmentId) => `${segmentId}:video`;
export const spanOf = (segment) => Math.round(segment.duration * (segment.speed || 1));
export const minSpeedOf = (segment) => (segment.speedCurve?.length >= 2 ? Math.min(...segment.speedCurve.map((p) => p.v)) : segment.speed || 1);

export const videoToolsAvailable = () => Boolean(bridge.videoTools);

// Why a clip cannot be processed, or null.
export function processingBlock(material) {
  if (material?.kind !== "video") return "Only video clips can be processed.";
  if (!material.path || /^(data|blob):/.test(material.path)) return "This clip has no media file to process.";
  if (/^(yuva|rgba|bgra|argb|abgr)/.test(material.pixFmt || "")) return "Clips with transparency cannot be processed.";
  return null;
}

// The unprocessed file and range a clip stands for.
export function originalOf(project, segment) {
  const saved = segment.original;
  if (!saved) {
    return { material: project.materials[segment.materialId], sourceStart: segment.sourceStart, reverse: Boolean(segment.reverse), audioOverride: segment.audioOverride || null };
  }
  const spec = segment.processing || {};
  const length = spanOf(segment);
  // A reversed file runs from the end of the processed range back to its start.
  const sourceStart = spec.reverse ? Math.max(0, saved.rangeStart + saved.rangeSpan - segment.sourceStart - length) : saved.rangeStart + segment.sourceStart;
  const override = segment.audioOverride ? { ...segment.audioOverride, from: segment.audioOverride.from + saved.rangeStart } : saved.audioOverride;
  return { material: project.materials[saved.materialId], sourceStart, reverse: spec.reverse ? false : Boolean(segment.reverse), audioOverride: override || null };
}

// The processing steps a clip's settings call for.
export function buildSteps(spec, segment) {
  const steps = [];
  if (spec.deflicker) steps.push({ type: "deflicker", strength: spec.deflicker.strength, mode: spec.deflicker.mode });
  if (spec.denoise) steps.push({ type: "denoise", level: spec.denoise === "strong" ? "high" : "medium", method: "hqdn3d" });
  if (spec.stabilize) steps.push({ type: "stabilize", level: spec.stabilize });
  if (spec.reverse) steps.push({ type: "reverse" });
  const speed = minSpeedOf(segment);
  if (spec.smooth && speed < 1) steps.push({ type: "slowmo", speed, mode: spec.smooth === "blend" ? "blend" : "high" });
  else if (spec.flow) steps.push({ type: "interpolate", fps: spec.flow, mode: "high" });
  if (spec.quality || spec.superRes) {
    steps.push({ type: "enhance", target: spec.superRes || "source", sharpness: spec.quality === "uhd" ? 80 : 50, denoise: !spec.denoise });
  }
  return steps;
}

const fullSpec = (spec) => Object.fromEntries(SPEC_KEYS.map((k) => [k, spec[k] || null]));
const lookup = (segmentId) => findSegment(useEditor.getState().project, segmentId)?.segment || null;

export function cancelProcessing(segmentId) {
  const job = useJobs.getState().jobs[jobKey(segmentId)];
  if (job?.jobId) bridge.videoTools?.cancel(job.jobId);
  useJobs.getState().done(jobKey(segmentId));
}

function restore(segment) {
  const store = useEditor.getState();
  const original = originalOf(store.project, segment);
  if (!original.material) return store.showToast("The original media of this clip is gone.");
  store.update(segment.id, {
    materialId: original.material.id,
    sourceStart: original.sourceStart,
    reverse: original.reverse,
    audioOverride: original.audioOverride,
    processing: null,
    original: null,
    stabilize: 0,
  });
}

// patch: any of SPEC_KEYS; a falsy value switches that step off.
export async function setProcessing(segmentId, patch) {
  const store = useEditor.getState();
  const segment = lookup(segmentId);
  if (!segment) return;
  const spec = fullSpec({ ...(segment.processing || {}), ...patch });
  cancelProcessing(segmentId);
  const base = originalOf(store.project, segment);
  const steps = buildSteps(spec, segment);
  if (!steps.length) {
    // Nothing to render (all off, or slow motion chosen while at full speed).
    if (segment.original) restore(segment);
    const wanted = SPEC_KEYS.some((k) => spec[k]);
    store.update(segmentId, { processing: wanted ? spec : null, stabilize: 0 });
    return;
  }
  const block = processingBlock(base.material);
  if (block) return store.showToast(block);
  if (!bridge.videoTools) return store.showToast("This needs the desktop app.");

  const jobs = useJobs.getState();
  const key = jobKey(segmentId);
  const jobId = crypto.randomUUID();
  jobs.start(key, "Processing", { jobId, changed: Object.keys(patch) });
  const off = bridge.videoTools.onProgress((p) => p.jobId === jobId && useJobs.getState().update(key, { progress: p.progress, label: p.stage }));
  const span = spanOf(segment);
  try {
    const result = await bridge.videoTools.process({ jobId, input: base.material.path, startUs: base.sourceStart, durationUs: span, steps });
    const state = useEditor.getState();
    const now = lookup(segmentId);
    // Cancelled, or replaced by a newer job.
    if (useJobs.getState().jobs[key]?.jobId !== jobId) return;
    if (!now) return useJobs.getState().done(key);
    const current = originalOf(state.project, now);
    if (current.sourceStart !== base.sourceStart || spanOf(now) !== span || current.material?.id !== base.material.id) {
      useJobs.getState().fail(key, "The clip changed while processing. Apply again.");
      return;
    }
    const { id, proxyPath, url, ...rest } = base.material;
    const material = createMaterial("video", {
      ...rest,
      path: result.path,
      processedPath: result.path,
      proxyPath: null,
      processedFrom: base.material.id,
      imported: false, // the media panel keeps showing the original file
      duration: result.duration,
      width: result.width,
      height: result.height,
      fps: result.fps,
      rotation: 0,
      pixFmt: "yuv420p",
      hasAudio: result.hasAudio,
    });
    let project = ops.addMaterial(state.project, material);
    // A separate processed soundtrack keeps lining up, except when reversed.
    const override = !spec.reverse && base.audioOverride ? { ...base.audioOverride, from: base.audioOverride.from - base.sourceStart } : null;
    project = ops.updateSegment(project, segmentId, {
      materialId: material.id,
      sourceStart: 0,
      reverse: spec.reverse ? false : base.reverse,
      audioOverride: override,
      processing: spec,
      original: { materialId: base.material.id, rangeStart: base.sourceStart, rangeSpan: span, audioOverride: base.audioOverride },
      stabilize: spec.stabilize || 0,
    });
    state.commit(project, { label: "Process video" });
    useJobs.getState().done(key);
    state.loadMediaInfo?.(material);
  } catch (error) {
    if (useJobs.getState().jobs[key]?.jobId !== jobId) return;
    if (/cancel/i.test(error.message)) useJobs.getState().done(key);
    else {
      useJobs.getState().fail(key, error.message);
      useEditor.getState().showToast(error.message);
    }
  } finally {
    off?.();
  }
}

// Reverse as a pre-rendered file, which plays smoothly and has sound. Without
// the desktop app the clip is only flagged and rendered frame by frame.
export async function toggleReverse(segmentId) {
  const store = useEditor.getState();
  const segment = lookup(segmentId);
  if (!segment) return;
  if (segment.processing?.reverse) return setProcessing(segmentId, { reverse: null });
  if (segment.reverse) return store.update(segmentId, { reverse: false });
  const material = store.project.materials[segment.materialId];
  if (!bridge.videoTools || processingBlock(material)) return store.update(segmentId, { reverse: true });
  return setProcessing(segmentId, { reverse: true });
}
