// Turns "the project at time t" into an ordered list of render layers.
//
// Draw order is bottom to top: the main track first, then the other tracks
// from the bottom of the track list to the top (track 0 is drawn last).
// Effect, filter and adjust tracks apply to everything drawn below them.
//
// Transform units: x and y move the clip's centre in half-canvas units
// (x = 1 puts the centre on the right edge), y grows downward; rotation is
// in degrees; scale 1 means "fit inside the canvas".

import { US, segmentEnd } from "./project.js";
import { applyKeyframes } from "./keyframes.js";

// Source time (µs) a segment shows at timeline time `t`.
export function sourceTimeAt(segment, t) {
  const local = Math.min(Math.max(0, t - segment.start), segment.duration);
  if (segment.freeze) return segment.sourceStart;
  const speed = segment.speed || 1;
  let used;
  if (Array.isArray(segment.speedCurve) && segment.speedCurve.length >= 2) {
    used = curveSourceOffset(segment, local);
  } else {
    used = local * speed;
  }
  if (segment.reverse) {
    const span = segment.duration * speed;
    return Math.max(segment.sourceStart, Math.round(segment.sourceStart + span - used - 1));
  }
  return Math.round(segment.sourceStart + used);
}

// Curve speed: points { t: 0..1 of the clip, v: speed multiplier }. The
// clip's source span is fixed (duration × speed); the curve redistributes
// it, so the integral is normalised to that span.
function curveSourceOffset(segment, local) {
  const points = [...segment.speedCurve].sort((a, b) => a.t - b.t);
  const speedAt = (x) => {
    if (x <= points[0].t) return points[0].v;
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      if (x <= b.t) return a.v + ((b.v - a.v) * (x - a.t)) / Math.max(1e-9, b.t - a.t);
    }
    return points[points.length - 1].v;
  };
  const steps = 64;
  const target = local / segment.duration;
  let total = 0;
  let upTo = 0;
  for (let i = 0; i < steps; i += 1) {
    const x0 = i / steps;
    const x1 = (i + 1) / steps;
    const area = ((speedAt(x0) + speedAt(x1)) / 2) * (x1 - x0);
    total += area;
    if (x1 <= target) upTo += area;
    else if (x0 < target) upTo += ((speedAt(x0) + speedAt(target)) / 2) * (target - x0);
  }
  const span = segment.duration * (segment.speed || 1);
  return total > 0 ? (upTo / total) * span : local;
}

function identityDelta() {
  return { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, blur: 0, clip: null, reveal: undefined };
}

// The animation library uses +y up and counter-clockwise rotation (x/y: 2 =
// one canvas); segment transforms use +y down and clockwise rotation in the
// same half-canvas units, so y and rotation flip here.
function combineDelta(a, b) {
  const clip = b.clip && (b.clip.left || b.clip.right || b.clip.top || b.clip.bottom) ? b.clip : null;
  return {
    x: a.x + (b.x || 0),
    y: a.y - (b.y || 0),
    scale: a.scale * (b.scale ?? 1),
    scaleX: a.scaleX * (b.scaleX ?? 1),
    scaleY: a.scaleY * (b.scaleY ?? 1),
    rotation: a.rotation - (b.rotation || 0),
    opacity: a.opacity * (b.opacity ?? 1),
    blur: a.blur + (b.blur || 0),
    clip: clip
      ? { left: Math.max(a.clip?.left || 0, clip.left || 0), right: Math.max(a.clip?.right || 0, clip.right || 0), top: Math.max(a.clip?.top || 0, clip.top || 0), bottom: Math.max(a.clip?.bottom || 0, clip.bottom || 0) }
      : a.clip,
    reveal: b.reveal != null && b.reveal < 1 ? Math.min(b.reveal, a.reveal ?? 1) : a.reveal,
  };
}

// In/out/combo animation deltas at local time `local`.
function animationDelta(segment, local, getAnimation) {
  let delta = identityDelta();
  const animations = segment.animations;
  if (!animations || !getAnimation) return delta;
  const { in: enter, out: exit, combo } = animations;
  if (combo?.id) {
    const anim = getAnimation("combo", combo.id);
    if (anim) delta = combineDelta(delta, anim.transform(local / Math.max(1, segment.duration), { duration: segment.duration / US, period: combo.period || anim.period }));
  }
  if (enter?.id && local < (enter.duration || 0)) {
    const anim = getAnimation("in", enter.id);
    if (anim) delta = combineDelta(delta, anim.transform(local / enter.duration, { duration: enter.duration / US }));
  }
  if (exit?.id) {
    const start = segment.duration - (exit.duration || 0);
    if (local >= start) {
      const anim = getAnimation("out", exit.id);
      if (anim) delta = combineDelta(delta, anim.transform((local - start) / Math.max(1, exit.duration), { duration: exit.duration / US }));
    }
  }
  return delta;
}

function fadeGain(segment, local) {
  let gain = 1;
  if (segment.fadeIn > 0 && local < segment.fadeIn) gain *= local / segment.fadeIn;
  if (segment.fadeOut > 0 && local > segment.duration - segment.fadeOut) gain *= Math.max(0, (segment.duration - local) / segment.fadeOut);
  return gain;
}

function visualLayer(project, track, segment, t, getAnimation) {
  const material = project.materials[segment.materialId];
  if (!material) return null;
  const local = t - segment.start;
  const seg = applyKeyframes(segment, local);
  const delta = animationDelta(seg, local, getAnimation);
  const transform = { ...(seg.transform || {}) };
  transform.x = (transform.x || 0) + delta.x;
  transform.y = (transform.y || 0) + delta.y;
  transform.scale = (transform.scale ?? 1) * delta.scale;
  transform.scaleX = (transform.scaleX ?? 1) * delta.scaleX;
  transform.scaleY = (transform.scaleY ?? 1) * delta.scaleY;
  transform.rotation = (transform.rotation || 0) + delta.rotation;
  return {
    type: material.kind === "text" ? "text" : material.kind === "sticker" ? "sticker" : "media",
    trackId: track.id,
    main: track.main,
    segment: seg,
    material,
    local,
    progress: segment.duration > 0 ? local / segment.duration : 0,
    sourceTime: material.kind === "video" ? sourceTimeAt(segment, t) : 0,
    transform,
    opacity: (seg.opacity ?? 1) * delta.opacity,
    blur: delta.blur,
    clip: delta.clip,
    reveal: delta.reveal ?? 1,
  };
}

// Resolves the visible layers and audible sources at time `t`.
export function resolveFrame(project, t, { getAnimation = null } = {}) {
  const layers = [];
  const audio = [];
  const tracks = project.tracks;
  const ordered = [];
  const main = tracks.find((track) => track.main);
  if (main) ordered.push(main);
  for (let i = tracks.length - 1; i >= 0; i -= 1) if (!tracks[i].main) ordered.push(tracks[i]);

  for (const track of ordered) {
    const active = track.segments.filter((segment) => t >= segment.start && t < segmentEnd(segment));
    if (!active.length) continue;

    if (track.kind === "audio" || track.kind === "video") {
      if (!track.muted) {
        for (const segment of active) {
          const material = project.materials[segment.materialId];
          if (!material || segment.freeze) continue;
          if (material.kind === "video" && material.hasAudio === false) continue;
          if (material.kind !== "video" && material.kind !== "audio") continue;
          const local = t - segment.start;
          const seg = applyKeyframes(segment, local);
          audio.push({ segment: seg, material, trackId: track.id, sourceTime: sourceTimeAt(segment, t), gain: (seg.volume ?? 1) * fadeGain(segment, local) });
        }
      }
      if (track.kind === "audio" || track.hidden) continue;
    }
    if (track.hidden) continue;

    if (track.kind === "effect" || track.kind === "filter" || track.kind === "adjust") {
      for (const segment of active) {
        const local = t - segment.start;
        const seg = applyKeyframes(segment, local);
        const material = project.materials[segment.materialId] || {};
        layers.push({ type: track.kind, trackId: track.id, segment: seg, material, local, progress: local / segment.duration });
      }
      continue;
    }

    if (track.main && active.length === 2 && active[0].transition) {
      // Two clips overlap only inside a transition.
      const [from, to] = active;
      const span = segmentEnd(from) - to.start;
      layers.push({
        type: "transition",
        trackId: track.id,
        main: true,
        transition: from.transition,
        progress: span > 0 ? Math.min(1, Math.max(0, (t - to.start) / span)) : 1,
        from: visualLayer(project, track, from, t, getAnimation),
        to: visualLayer(project, track, to, t, getAnimation),
      });
      continue;
    }
    for (const segment of active) {
      const layer = visualLayer(project, track, segment, t, getAnimation);
      if (layer) layers.push(layer);
    }
  }
  return { time: t, layers, audio };
}

// Every segment the player should keep warm around `t` (now and the next
// `ahead` µs), so decoders are ready before a cut.
export function upcomingSegments(project, t, ahead = 2 * US) {
  const out = [];
  for (const track of project.tracks) {
    if (track.hidden && track.kind !== "audio") continue;
    for (const segment of track.segments) {
      if (segmentEnd(segment) > t && segment.start < t + ahead) out.push({ track, segment, material: project.materials[segment.materialId] });
    }
  }
  return out;
}
