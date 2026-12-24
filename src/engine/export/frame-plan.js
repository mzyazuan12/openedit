// Timing and sizing maths for the exporter's frame provider. Pure functions,
// covered by test/export-frame-plan.test.mjs.

import { US } from "../project.js";

// Timeline time of output frame `i`.
export function outputTime(rangeStart, i, fps) {
  return Math.round(rangeStart + (i * US) / fps);
}

export function frameCount(range, fps) {
  return Math.max(1, Math.round(((range.end - range.start) / US) * fps));
}

export function hasCurve(segment) {
  return Array.isArray(segment.speedCurve) && segment.speedCurve.length >= 2;
}

// Sources read by a sequential decoder. Reversed clips run backwards through
// the file, so they are left to <video> element seeking.
export function canDecode(layer) {
  const material = layer?.material;
  return Boolean(material && material.kind === "video" && material.path && !material.url && !layer.segment.reverse);
}

// The file to decode: the original when the preview needs a proxy (FFmpeg
// reads it directly), otherwise whatever the preview shows.
export function decodePath(material) {
  return material.needsProxy ? material.path : material.proxyPath || material.path;
}

// Samples per source second. At a constant speed, one sample per output frame;
// with a speed curve the step varies, so every source frame is kept.
export function decodeRate(segment, material, fps) {
  if (segment.freeze) return fps;
  if (hasCurve(segment)) return Math.min(120, material.fps > 0 ? material.fps : 30);
  const speed = segment.speed || 1;
  return fps / speed;
}

// Which decoded sample shows `sourceTime` for a decoder that began at `start`.
export function frameIndex(sourceTime, start, rate) {
  return Math.max(0, Math.floor(((sourceTime - start) * rate) / US + 0.01));
}

// The largest scale the clip is drawn at, from its static and keyframed
// transform. Animations can zoom past that, so they get headroom.
export function maxZoom(segment) {
  const t = segment.transform || {};
  const peak = (key, value) => Math.max(Math.abs(value ?? 1), ...(segment.keyframes?.[`transform.${key}`] || []).map((k) => Math.abs(Number(k.v) || 0)));
  let zoom = peak("scale", t.scale) * Math.max(peak("scaleX", t.scaleX), peak("scaleY", t.scaleY));
  const animations = segment.animations;
  if (animations?.in?.id || animations?.out?.id || animations?.combo?.id) zoom *= 2;
  return zoom;
}

// Size to decode at: never larger than the source, and never smaller than the
// size the compositor will draw the clip at in the output.
export function decodeSize(material, segment, outputWidth, outputHeight) {
  const width = material.width || outputWidth;
  const height = material.height || outputHeight;
  const crop = segment.crop || { w: 1, h: 1 };
  const contain = Math.min(outputWidth / (width * (crop.w || 1)), outputHeight / (height * (crop.h || 1)));
  const scale = Math.min(1, contain * Math.max(1, maxZoom(segment)));
  const even = (v) => Math.max(2, Math.round(v / 2) * 2);
  return scale >= 1 ? [width, height] : [even(width * scale), even(height * scale)];
}

// Whether an open decoder can serve `want` = { path, width, height, rate,
// sourceTime } without going backwards or skipping far ahead (a fresh seek is
// cheaper than reading through a long gap).
export function reusable(session, want, maxSkipSeconds = 2) {
  if (!session || session.path !== want.path || session.width !== want.width || session.height !== want.height) return false;
  if (Math.abs(session.rate - want.rate) > 1e-9) return false;
  if (want.sourceTime < session.start) return false;
  const index = frameIndex(want.sourceTime, session.start, session.rate);
  return index >= session.index && index - session.index <= Math.max(2, maxSkipSeconds * session.rate);
}
