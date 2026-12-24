// Runs the tracker on a clip and writes the resulting keyframes.

import { useEditor } from "../store.js";
import { findSegment, US } from "../../engine/project.js";
import { sourceTimeAt } from "../../engine/resolve.js";
import { trackBox, smoothResults } from "../../engine/tracking/tracker.js";
import { clipGeometry, canvasBoxToSource, sourceToCanvas } from "../../engine/tracking/geometry.js";
import { toSourceSamples, followKeys, holdKeys, maskKeys } from "../../engine/tracking/keys.js";
import { useJobs } from "../audio/jobs.js";
import { loadFrames } from "./frames.js";
import { spanOf } from "./apply.js";

export const trackKey = (segmentId) => `${segmentId}:track`;
const controllers = new Map();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lookup = (id) => findSegment(useEditor.getState().project, id);

export function cancelTracking(segmentId) {
  controllers.get(segmentId)?.abort();
  controllers.delete(segmentId);
  useJobs.getState().done(trackKey(segmentId));
}

// The video clip under an element at `time`: the main track first.
export function targetClip(project, segmentId, time) {
  const ordered = [...project.tracks].sort((a, b) => Number(Boolean(b.main)) - Number(Boolean(a.main)));
  for (const track of ordered) {
    if (track.kind !== "video" || track.hidden) continue;
    for (const segment of track.segments) {
      if (segment.id === segmentId || segment.disabled || time < segment.start || time >= segment.start + segment.duration) continue;
      if (project.materials[segment.materialId]?.kind === "video") return segment;
    }
  }
  return null;
}

// Where the mask sits on the canvas, as a box.
export function maskBox(canvas, segment, material, local) {
  const geometry = clipGeometry(canvas, segment, material, local);
  const center = segment.mask?.center || [0.5, 0.5];
  const size = segment.mask?.size || [0.5, 0.5];
  const { crop } = geometry;
  const middle = sourceToCanvas(geometry, crop.x + center[0] * crop.w, crop.y + center[1] * crop.h);
  const w = size[0] * geometry.width;
  const h = size[1] * geometry.height;
  return { x: middle.x - w / 2, y: middle.y - h / 2, w, h };
}

// Keyframe lists as they were before tracking; [] stands for "had none".
const snapshot = (segment, paths) => Object.fromEntries(paths.map((p) => [p, segment.keyframes?.[p] || []]));
const without = (segment) => ({ ...segment, keyframes: { ...(segment.keyframes || {}), ...(segment.tracking?.original || {}) } });

export function removeTracking(segmentId) {
  const found = lookup(segmentId);
  if (!found?.segment.tracking) return;
  const clean = without(found.segment);
  useEditor.getState().update(segmentId, { keyframes: clean.keyframes, tracking: null });
}

async function analyse(ownerId, clipId, box, anchor, { direction, scale }) {
  const jobs = useJobs.getState();
  const key = trackKey(ownerId);
  const jobId = crypto.randomUUID();
  cancelTracking(ownerId);
  const controller = new AbortController();
  controllers.set(ownerId, controller);
  jobs.start(key, "Reading frames", { jobId, progress: 0 });
  const { project } = useEditor.getState();
  const found = findSegment(project, clipId);
  const clip = found.segment;
  const material = project.materials[clip.materialId];
  const startUs = clip.sourceStart;
  const frames = await loadFrames(material, {
    startUs, durationUs: spanOf(clip), jobId, signal: controller.signal,
    onProgress: (p) => useJobs.getState().update(key, { progress: p * 0.4, label: "Reading frames" }),
  });
  if (controller.signal.aborted) throw new Error("Cancelled");
  const local = clamp(anchor - clip.start, 0, clip.duration);
  const geometry = clipGeometry(project.canvas, clip, material, local);
  const source = canvasBoxToSource(geometry, box);
  const start = Math.floor(((sourceTimeAt(clip, clip.start + local) - startUs) / US) * frames.fps);
  // "Forward" means later on the timeline, which a reversed clip plays backwards.
  const flipped = direction === "both" ? direction : (direction === "forward") !== Boolean(clip.reverse) ? "forward" : "backward";
  const results = await trackBox({
    frames,
    start: clamp(start, 0, frames.count - 1),
    box: { cx: source.u * frames.width, cy: source.v * frames.height, w: Math.max(8, source.w * frames.width), h: Math.max(8, source.h * frames.height) },
    direction: flipped,
    scale,
    signal: controller.signal,
    onProgress: (p) => useJobs.getState().update(key, { progress: 0.4 + p * 0.6, label: "Tracking" }),
  });
  const samples = toSourceSamples(smoothResults(results, 1), { width: frames.width, height: frames.height, fps: frames.fps, startUs: startUs + Math.round(US / frames.fps / 2) });
  return { samples, clip, material, project, fps: frames.fps, lost: results.filter((r) => r.lost).length, total: results.length };
}

async function guarded(ownerId, work) {
  const key = trackKey(ownerId);
  try {
    await work();
    useJobs.getState().done(key);
  } catch (error) {
    // A cancelled run leaves the job list to whoever cancelled it.
    if (/cancel/i.test(error.message)) return;
    useJobs.getState().fail(key, error.message);
    useEditor.getState().showToast(error.message);
  }
}

function finish(segmentId, keys, tracking, info) {
  if (!keys) throw new Error("Nothing was tracked inside this clip's time range.");
  const found = lookup(segmentId);
  if (!found) return;
  const clean = without(found.segment);
  const original = snapshot(clean, Object.keys(keys));
  useEditor.getState().update(segmentId, {
    keyframes: { ...clean.keyframes, ...keys },
    tracking: { ...tracking, original: { ...(found.segment.tracking?.original || {}), ...original } },
  });
  if (info.lost) useEditor.getState().showToast(`Tracking lost the object in ${info.lost} of ${info.total} frames.`);
}

// "Motion tracking": the element follows what is inside `box` (canvas pixels).
export function trackFollow(segmentId, box, options) {
  return guarded(segmentId, async () => {
    const { project, time } = useEditor.getState();
    const follower = findSegment(project, segmentId)?.segment;
    const anchor = clamp(time, follower.start, follower.start + follower.duration - 1);
    const clip = targetClip(project, segmentId, anchor);
    if (!clip) throw new Error("Put a video under this element at the playhead to track it.");
    const info = await analyse(segmentId, clip.id, box, anchor, options);
    const now = lookup(segmentId)?.segment;
    if (!now) return;
    const keys = followKeys({ canvas: info.project.canvas, follower: without(now), clip: info.clip, material: info.material, samples: info.samples, anchor, fps: info.fps, scale: options.scale, distance: options.distance });
    finish(segmentId, keys, { type: "follow", targetId: clip.id, direction: options.direction, scale: options.scale, distance: options.distance }, info);
  });
}

// "Camera tracking": the clip moves so the boxed object stays put.
export function trackCamera(segmentId, box, options) {
  return guarded(segmentId, async () => {
    const { time } = useEditor.getState();
    const segment = lookup(segmentId)?.segment;
    const anchor = clamp(time, segment.start, segment.start + segment.duration - 1);
    const info = await analyse(segmentId, segmentId, box, anchor, { direction: options.direction, scale: options.lockSize });
    // The box was drawn over the clip as it looks now; the new keys start from
    // the clip without earlier tracking.
    const keys = holdKeys({ canvas: info.project.canvas, clip: without(info.clip), material: info.material, samples: info.samples, anchor, fps: info.fps, lockSize: options.lockSize, fit: options.fit });
    finish(segmentId, keys, { type: "camera", direction: options.direction, fit: options.fit, lockSize: options.lockSize }, info);
    if (options.blur) useEditor.getState().update(segmentId, { background: { type: "blur", blur: 50 } });
  });
}

// Mask tracking: the clip's mask stays on what it covers now.
export function trackMask(segmentId, options) {
  return guarded(segmentId, async () => {
    const { project, time } = useEditor.getState();
    const segment = findSegment(project, segmentId)?.segment;
    if (!segment?.mask) throw new Error("Add a mask first.");
    const anchor = clamp(time, segment.start, segment.start + segment.duration - 1);
    const material = project.materials[segment.materialId];
    const box = maskBox(project.canvas, without(segment), material, anchor - segment.start);
    const info = await analyse(segmentId, segmentId, box, anchor, { direction: options.direction, scale: true });
    const keys = maskKeys({ clip: without(info.clip), samples: info.samples, anchor, fps: info.fps, scale: true });
    finish(segmentId, keys, { type: "mask", direction: options.direction }, info);
  });
}
