// Turns "the project at time t" into an ordered list of render layers.
//
// Draw order is bottom to top: the main track first, then the other tracks
// from the bottom of the track list to the top (track 0 is drawn last).
// Effect, filter and adjust tracks apply to everything drawn below them.
// Disabled clips are skipped; compound clips expand into their own layers.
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
  const used = hasCurve(segment) ? curveSourceOffset(segment, local) : local * speed;
  if (segment.reverse) {
    const span = segment.duration * speed;
    return Math.max(segment.sourceStart, Math.round(segment.sourceStart + span - used - 1));
  }
  return Math.round(segment.sourceStart + used);
}

// ------------------------------------------------------------- curve speed
// Points { t: 0..1 of the clip, v: speed multiplier }, linear in between and
// flat before the first and after the last. The clip's source span is fixed
// (duration × speed); the curve redistributes it.

export function hasCurve(segment) {
  return Array.isArray(segment.speedCurve) && segment.speedCurve.length >= 2;
}

function sortedCurve(curve) {
  return [...curve].sort((a, b) => a.t - b.t);
}

export function curveSpeedAt(curve, x) {
  const points = sortedCurve(curve);
  if (x <= points[0].t) return points[0].v;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (x <= b.t) return a.v + ((b.v - a.v) * (x - a.t)) / Math.max(1e-9, b.t - a.t);
  }
  return points[points.length - 1].v;
}

// ∫ v(t) dt from 0 to x (x within 0..1).
function curveIntegral(curve, x) {
  const to = Math.min(1, Math.max(0, x));
  const stops = [0, ...sortedCurve(curve).map((p) => p.t).filter((t) => t > 0 && t < to), to];
  let total = 0;
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i];
    const b = stops[i + 1];
    total += ((curveSpeedAt(curve, a) + curveSpeedAt(curve, b)) / 2) * (b - a);
  }
  return total;
}

// Average speed over the curve: the new length is source span / average.
export function curveAverage(curve) {
  if (!Array.isArray(curve) || curve.length < 2) return 1;
  return curveIntegral(curve, 1) || 1;
}

function curveSourceOffset(segment, local) {
  const span = segment.duration * (segment.speed || 1);
  const total = curveIntegral(segment.speedCurve, 1);
  return total > 0 ? (curveIntegral(segment.speedCurve, local / segment.duration) / total) * span : local;
}

// The curve with values as the actual speed multipliers at each point.
function instantaneousCurve(segment) {
  const factor = (segment.speed || 1) / curveAverage(segment.speedCurve);
  return sortedCurve(segment.speedCurve).map((p) => ({ t: p.t, v: p.v * factor }));
}

// The part of a curve between x0 and x1 (may reach outside 0..1), as 0..1.
function sliceCurve(curve, x0, x1) {
  const width = Math.max(1e-9, x1 - x0);
  const inner = curve.filter((p) => p.t > x0 + 1e-6 && p.t < x1 - 1e-6);
  return [{ t: x0, v: curveSpeedAt(curve, x0) }, ...inner, { t: x1, v: curveSpeedAt(curve, x1) }]
    .map((p) => ({ t: Math.round(((p.t - x0) / width) * 1e6) / 1e6, v: p.v }));
}

// Source used from the clip's in point after `x` µs of timeline; extends past
// either end at the edge speed.
function sourceOffsetAt(segment, x) {
  const speed = segment.speed || 1;
  if (!hasCurve(segment)) return x * speed;
  const curve = instantaneousCurve(segment);
  const D = segment.duration;
  if (x < 0) return x * curve[0].v;
  if (x > D) return D * speed + (x - D) * curve[curve.length - 1].v;
  return curveSourceOffset(segment, x);
}

// Speed (source µs per timeline µs) at the two ends of a clip.
export function edgeSpeeds(segment) {
  if (!hasCurve(segment)) return [segment.speed || 1, segment.speed || 1];
  const curve = instantaneousCurve(segment);
  return [curve[0].v, curve[curve.length - 1].v];
}

// The timing of the window [from, to] (µs from the clip's current start; may
// reach outside the clip) of a segment: used by trim, split and compounds.
export function retime(segment, from, to) {
  const duration = Math.round(to - from);
  const out = { duration, sourceStart: segment.sourceStart, speed: segment.speed ?? 1, speedCurve: segment.speedCurve ?? null };
  if (segment.freeze) return out;
  const speed = segment.speed || 1;
  const a = sourceOffsetAt(segment, from);
  const b = sourceOffsetAt(segment, to);
  out.sourceStart = Math.max(0, Math.round(segment.reverse ? segment.sourceStart + segment.duration * speed - b : segment.sourceStart + a));
  if (hasCurve(segment) && duration > 0) {
    out.speedCurve = sliceCurve(instantaneousCurve(segment), from / segment.duration, to / segment.duration);
    out.speed = (b - a) / duration;
  }
  return out;
}

// ---------------------------------------------------------- compound clips
// A compound material holds its own tracks ({ timeline: { tracks } }); the
// segment's source time is the time inside that timeline.

const MAX_DEPTH = 8;

function isCompound(material) {
  return material?.kind === "compound" && Array.isArray(material.timeline?.tracks);
}

// The segments inside a compound segment, mapped onto the outer timeline
// (nested compounds included). Ids are "outer/inner", matching resolveFrame.
// A compound with its own speed curve is mapped with its average speed.
export function expandCompound(project, outer, depth = 0) {
  const material = project.materials[outer.materialId];
  if (!isCompound(material) || depth >= MAX_DEPTH) return [];
  const speed = outer.speed || 1;
  const a = outer.sourceStart || 0;
  const b = a + outer.duration * speed;
  const out = [];
  for (const track of material.timeline.tracks) {
    for (const segment of track.segments) {
      if (segment.disabled) continue;
      const lo = Math.max(segment.start, a);
      const hi = Math.min(segmentEnd(segment), b);
      if (hi - lo < 1000) continue;
      const part = retime(segment, lo - segment.start, hi - segment.start);
      const duration = Math.round((hi - lo) / speed);
      const mapped = {
        ...segment,
        ...part,
        id: `${outer.id}/${segment.id}`,
        start: Math.round(outer.start + (outer.reverse ? b - hi : lo - a) / speed),
        duration,
        speed: (part.speed || 1) * speed,
        reverse: Boolean(segment.reverse) !== Boolean(outer.reverse),
        volume: (segment.volume ?? 1) * (outer.volume ?? 1),
        keyframes: {},
      };
      if (part.speedCurve) {
        const curve = part.speedCurve.map((p) => ({ t: outer.reverse ? 1 - p.t : p.t, v: p.v * speed }));
        mapped.speedCurve = curve.sort((x, y) => x.t - y.t);
      }
      for (const [path, list] of Object.entries(segment.keyframes || {})) {
        mapped.keyframes[path] = list
          .map((key) => {
            const t = Math.round((key.t - (lo - segment.start)) / speed);
            return { ...key, t: outer.reverse ? duration - t : t };
          })
          .sort((x, y) => x.t - y.t);
      }
      if (isCompound(project.materials[segment.materialId])) {
        for (const item of expandCompound(project, mapped, depth + 1)) out.push(item);
      } else {
        out.push({ track, segment: mapped, material: project.materials[segment.materialId] });
      }
    }
  }
  return out;
}

// The project with disabled clips removed and compound clips unpacked onto
// extra tracks: what the offline audio mix should read.
export function audioTimeline(project) {
  const tracks = [];
  for (const track of project.tracks) {
    const plain = [];
    const nested = [];
    for (const segment of track.segments) {
      if (segment.disabled) continue;
      if (isCompound(project.materials[segment.materialId])) nested.push(segment);
      else plain.push(segment);
    }
    tracks.push({ ...track, segments: plain });
    if (track.muted) continue;
    for (const outer of nested) {
      expandCompound(project, outer).forEach((item, index) => {
        if (item.track.muted) return;
        const segment = { ...item.segment };
        if (Math.abs(segment.start - outer.start) < 1000) segment.fadeIn = Math.max(segment.fadeIn || 0, outer.fadeIn || 0);
        if (Math.abs(segmentEnd(segment) - segmentEnd(outer)) < 1000) segment.fadeOut = Math.max(segment.fadeOut || 0, outer.fadeOut || 0);
        tracks.push({ id: `${outer.id}#${index}`, kind: item.track.kind, main: false, muted: false, hidden: false, locked: false, segments: [segment] });
      });
    }
  }
  return { ...project, tracks };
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

// Applies a compound clip's own transform to a layer from inside it.
export function composeTransform(outer = {}, inner = {}, canvas) {
  const halfW = canvas.width / 2;
  const halfH = canvas.height / 2;
  const sx = (outer.scale ?? 1) * (outer.scaleX ?? 1);
  const sy = (outer.scale ?? 1) * (outer.scaleY ?? 1);
  const px = (inner.x || 0) * halfW * sx * (outer.flipH ? -1 : 1);
  const py = (inner.y || 0) * halfH * sy * (outer.flipV ? -1 : 1);
  const angle = ((outer.rotation || 0) * Math.PI) / 180;
  const mirrored = Boolean(outer.flipH) !== Boolean(outer.flipV);
  return {
    ...inner,
    x: (outer.x || 0) + (px * Math.cos(angle) - py * Math.sin(angle)) / halfW,
    y: (outer.y || 0) + (px * Math.sin(angle) + py * Math.cos(angle)) / halfH,
    scale: (inner.scale ?? 1) * (outer.scale ?? 1),
    scaleX: (inner.scaleX ?? 1) * (outer.scaleX ?? 1),
    scaleY: (inner.scaleY ?? 1) * (outer.scaleY ?? 1),
    rotation: (mirrored ? -1 : 1) * (inner.rotation || 0) + (outer.rotation || 0),
    flipH: Boolean(inner.flipH) !== Boolean(outer.flipH),
    flipV: Boolean(inner.flipV) !== Boolean(outer.flipV),
  };
}

// The compound clip's look (colour, filter, effects, mask, blend) applied to
// a layer inside it.
function mergeLook(outer, inner) {
  const merged = {
    ...inner,
    id: `${outer.id}/${inner.id}`,
    speed: (inner.speed || 1) * (outer.speed || 1),
    reverse: Boolean(inner.reverse) !== Boolean(outer.reverse),
    speedCurve: inner.speedCurve || outer.speedCurve || null,
  };
  if (outer.adjust && Object.values(outer.adjust).some(Boolean)) {
    const adjust = { ...(inner.adjust || {}) };
    for (const [key, value] of Object.entries(outer.adjust)) if (typeof value === "number") adjust[key] = (adjust[key] || 0) + value;
    merged.adjust = adjust;
  }
  if (outer.filter && !inner.filter) merged.filter = outer.filter;
  if (outer.effects?.length) merged.effects = [...(inner.effects || []), ...outer.effects];
  if (outer.mask && !inner.mask) merged.mask = outer.mask;
  if (outer.chroma && !inner.chroma) merged.chroma = outer.chroma;
  if (outer.blend && outer.blend !== "normal") merged.blend = outer.blend;
  if (outer.background) merged.background = outer.background;
  return merged;
}

function wrapLayer(outer, layer, track, canvas) {
  if (!layer) return layer;
  if (layer.type === "transition") {
    return { ...layer, trackId: track.id, main: track.main && layer.main, from: wrapLayer(outer, layer.from, track, canvas), to: wrapLayer(outer, layer.to, track, canvas) };
  }
  if (layer.type === "effect" || layer.type === "filter" || layer.type === "adjust") {
    return { ...layer, trackId: track.id, segment: { ...layer.segment, id: `${outer.segment.id}/${layer.segment.id}` } };
  }
  return {
    ...layer,
    trackId: track.id,
    main: track.main && layer.main,
    segment: mergeLook(outer.segment, layer.segment),
    transform: composeTransform(outer.transform, layer.transform, canvas),
    opacity: layer.opacity * outer.opacity,
    blur: (layer.blur || 0) + (outer.blur || 0),
    clip: outer.clip || layer.clip,
    reveal: Math.min(layer.reveal ?? 1, outer.reveal ?? 1),
  };
}

// Resolves the visible layers and audible sources at time `t`.
export function resolveFrame(project, t, { getAnimation = null, depth = 0 } = {}) {
  const layers = [];
  const audio = [];
  const tracks = project.tracks;
  const ordered = [];
  const main = tracks.find((track) => track.main);
  if (main) ordered.push(main);
  for (let i = tracks.length - 1; i >= 0; i -= 1) if (!tracks[i].main) ordered.push(tracks[i]);

  const cache = new Map();
  const innerFrame = (segment) => {
    let frame = cache.get(segment.id);
    if (!frame) {
      const material = project.materials[segment.materialId];
      const inside = { ...project, tracks: material.timeline.tracks };
      frame = depth < MAX_DEPTH ? resolveFrame(inside, sourceTimeAt(segment, t), { getAnimation, depth: depth + 1 }) : { layers: [], audio: [] };
      cache.set(segment.id, frame);
    }
    return frame;
  };
  // The layers one clip draws: itself, or everything inside a compound.
  const layersOf = (track, segment) => {
    const layer = visualLayer(project, track, segment, t, getAnimation);
    if (!layer) return [];
    if (!isCompound(layer.material)) return [layer];
    return innerFrame(segment).layers.map((item) => wrapLayer(layer, item, track, project.canvas));
  };

  for (const track of ordered) {
    const active = track.segments.filter((segment) => !segment.disabled && t >= segment.start && t < segmentEnd(segment));
    if (!active.length) continue;

    if (track.kind === "audio" || track.kind === "video") {
      if (!track.muted) {
        for (const segment of active) {
          const material = project.materials[segment.materialId];
          if (!material || segment.freeze) continue;
          const local = t - segment.start;
          const seg = applyKeyframes(segment, local);
          const gain = (seg.volume ?? 1) * fadeGain(segment, local);
          if (isCompound(material)) {
            for (const item of innerFrame(segment).audio) {
              audio.push({ ...item, trackId: track.id, gain: item.gain * gain, segment: { ...item.segment, id: `${segment.id}/${item.segment.id}`, speed: (item.segment.speed || 1) * (segment.speed || 1), reverse: Boolean(item.segment.reverse) !== Boolean(segment.reverse) } });
            }
            continue;
          }
          if (material.kind === "video" && material.hasAudio === false) continue;
          if (material.kind !== "video" && material.kind !== "audio") continue;
          audio.push({ segment: seg, material, trackId: track.id, sourceTime: sourceTimeAt(segment, t), gain });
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
      const progress = span > 0 ? Math.min(1, Math.max(0, (t - to.start) / span)) : 1;
      const a = layersOf(track, from);
      const b = layersOf(track, to);
      if (a.length <= 1 && b.length <= 1 && a[0]?.type !== "transition" && b[0]?.type !== "transition") {
        layers.push({ type: "transition", trackId: track.id, main: true, transition: from.transition, progress, from: a[0] || null, to: b[0] || null });
      } else {
        // A compound clip with several layers cross-fades.
        for (const layer of a) layers.push({ ...layer, opacity: (layer.opacity ?? 1) * (1 - progress) });
        for (const layer of b) layers.push({ ...layer, opacity: (layer.opacity ?? 1) * progress });
      }
      continue;
    }
    for (const segment of active) layers.push(...layersOf(track, segment));
  }
  return { time: t, layers, audio };
}

// Every segment the player should keep warm around `t` (now and the next
// `ahead` µs), so decoders are ready before a cut.
export function upcomingSegments(project, t, ahead = 2 * US) {
  const out = [];
  const wanted = (segment) => segmentEnd(segment) > t && segment.start < t + ahead;
  for (const track of project.tracks) {
    if (track.hidden && track.kind !== "audio") continue;
    for (const segment of track.segments) {
      if (segment.disabled || !wanted(segment)) continue;
      const material = project.materials[segment.materialId];
      if (isCompound(material)) {
        for (const item of expandCompound(project, segment)) if (wanted(item.segment)) out.push(item);
      } else {
        out.push({ track, segment, material });
      }
    }
  }
  return out;
}
