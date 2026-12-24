// Timeline operations. Every function takes a project and returns a new one;
// the input is never mutated, so undo is a stack of snapshots.
//
// Rules:
// - The main track is magnetic: its clips sit end to end from 0 with no gaps.
//   A transition on a clip makes the next clip start `transition.duration`
//   earlier, so the two overlap for the transition.
// - Other tracks are free: clips go where they are dropped, never overlap on
//   one track, and a clip that would overlap moves to another track of the
//   same kind (a new one above if needed).
// - Tracks other than the main track are removed when they become empty.

import { US, createTrack, createSegment, segmentEnd, findSegment, mainTrack } from "./project.js";

export const MIN_DURATION = Math.round(US / 30);

function clone(project) {
  const next = structuredClone(project);
  next.updatedAt = Date.now();
  return next;
}

function isVisualKind(kind) {
  return kind === "video" || kind === "image";
}

function trackKindFor(materialKind) {
  if (isVisualKind(materialKind)) return "video";
  if (materialKind === "transition") return null;
  return materialKind;
}

// The most source time a segment may use, or Infinity for stills and generated material.
export function sourceLimit(material) {
  if (!material) return Infinity;
  if (material.kind === "video" || material.kind === "audio") return material.duration || Infinity;
  return Infinity;
}

export function reflowMain(project) {
  const track = mainTrack(project);
  if (!track) return project;
  let time = 0;
  track.segments.forEach((segment, index) => {
    segment.start = time;
    const next = track.segments[index + 1];
    const transition = next && segment.transition ? Math.min(segment.transition.duration, segment.duration / 2, next.duration / 2) : 0;
    if (segment.transition && !next) segment.transition = null;
    time = segmentEnd(segment) - Math.max(0, Math.round(transition));
  });
  return project;
}

function pruneTracks(project) {
  project.tracks = project.tracks.filter((track) => track.main || track.segments.length > 0);
  return project;
}

function overlaps(track, start, end, ignoreId) {
  return track.segments.some((segment) => segment.id !== ignoreId && segment.start < end && segmentEnd(segment) > start);
}

// Finds a track of `kind` free over [start, end), preferring `preferId`, or
// makes a new one. New visual tracks go just above the main track; other
// kinds above every video track (text and stickers on top, audio at the
// bottom), as an editor's timeline shows them.
function freeTrack(project, kind, start, end, { preferId, ignoreId } = {}) {
  const preferred = preferId && project.tracks.find((track) => track.id === preferId);
  if (preferred && preferred.kind === kind && !preferred.main && !preferred.locked && !overlaps(preferred, start, end, ignoreId)) return preferred;
  const candidates = project.tracks.filter((track) => track.kind === kind && !track.main && !track.locked);
  // Search from the track nearest the main track outward.
  const ordered = kind === "audio" ? candidates : [...candidates].reverse();
  for (const track of ordered) if (!overlaps(track, start, end, ignoreId)) return track;
  const track = createTrack(kind);
  if (kind === "audio") {
    project.tracks.push(track);
  } else {
    const mainIndex = project.tracks.findIndex((item) => item.main);
    const topOfKind = project.tracks.findIndex((item) => item.kind === kind && !item.main);
    let index;
    if (kind === "video") index = topOfKind >= 0 ? topOfKind : Math.max(0, mainIndex);
    else index = topOfKind >= 0 ? topOfKind : 0;
    project.tracks.splice(index, 0, track);
  }
  return track;
}

function sortTrack(track) {
  track.segments.sort((a, b) => a.start - b.start);
}

export function addMaterial(project, material) {
  const next = clone(project);
  next.materials[material.id] = material;
  return next;
}

// Index in the main track for a drop at `time`: before the first clip whose
// middle is after the drop point.
export function mainInsertIndex(track, time) {
  const index = track.segments.findIndex((segment) => segment.start + segment.duration / 2 > time);
  return index < 0 ? track.segments.length : index;
}

// Adds a clip for `materialId`. Visual clips go to the main track at `at`
// unless `overlay` is set; other kinds go to a free track of their kind.
export function addClip(project, materialId, { at = null, duration = null, overlay = false, trackId = null, fields = {} } = {}) {
  const next = clone(project);
  const material = next.materials[materialId];
  if (!material) throw new Error(`No material ${materialId}`);
  const kind = trackKindFor(material.kind);
  if (!kind) throw new Error(`${material.kind} cannot be placed on a track.`);
  const length = Math.max(MIN_DURATION, Math.round(duration ?? (material.kind === "video" || material.kind === "audio" ? material.duration : 5 * US)));
  const segment = createSegment(material, { duration: length, ...fields });
  const main = mainTrack(next);
  if (kind === "video" && !overlay && (!trackId || trackId === main.id)) {
    const index = at == null ? main.segments.length : mainInsertIndex(main, at);
    main.segments.splice(index, 0, segment);
    reflowMain(next);
  } else {
    segment.start = Math.max(0, Math.round(at ?? 0));
    const track = freeTrack(next, kind, segment.start, segment.start + length, { preferId: trackId });
    track.segments.push(segment);
    sortTrack(track);
  }
  return { project: next, segmentId: segment.id };
}

// Moves a clip. On the main track this reorders; elsewhere it places the clip
// at `start` on `trackId` (or another free track of that kind). A clip may move
// between the main track and an overlay video track.
export function moveSegment(project, segmentId, { start, trackId = null }) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found) return project;
  const { track: from, segment } = found;
  if (from.locked) return project;
  const target = trackId ? next.tracks.find((track) => track.id === trackId) : from;
  if (!target || target.locked) return project;
  const material = next.materials[segment.materialId];
  const kind = trackKindFor(material?.kind) || from.kind;
  if (target.kind !== kind) return project;
  from.segments = from.segments.filter((item) => item.id !== segmentId);
  if (target.main) {
    segment.transition = segment.transition || null;
    const index = mainInsertIndex(target, start);
    target.segments.splice(index, 0, segment);
  } else {
    segment.transition = null;
    segment.start = Math.max(0, Math.round(start));
    const track = freeTrack(next, kind, segment.start, segmentEnd(segment), { preferId: target.id, ignoreId: segmentId });
    track.segments.push(segment);
    sortTrack(track);
  }
  reflowMain(next);
  pruneTracks(next);
  return next;
}

// Drags one edge of a clip to `time` (timeline µs). The left edge also moves
// the source in point; both edges are limited by the source length.
export function trimSegment(project, segmentId, edge, time) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found || found.track.locked) return project;
  const { track, segment, index } = found;
  const material = next.materials[segment.materialId];
  const limit = sourceLimit(material);
  const speed = segment.speed || 1;
  if (edge === "left") {
    const end = segmentEnd(segment);
    let start = Math.min(Math.round(time), end - MIN_DURATION);
    if (!track.main) {
      const previous = track.segments[index - 1];
      start = Math.max(start, previous ? segmentEnd(previous) : 0);
    }
    let sourceStart = segment.sourceStart + (start - segment.start) * speed;
    if (sourceStart < 0) {
      start -= sourceStart / speed;
      sourceStart = 0;
    }
    if (track.main) {
      // On the main track the clip keeps its position; only its length changes.
      segment.duration = Math.round(end - start);
      segment.sourceStart = Math.round(sourceStart);
    } else {
      segment.start = Math.round(Math.max(0, start));
      segment.duration = Math.round(end - segment.start);
      segment.sourceStart = Math.round(sourceStart);
    }
  } else {
    let end = Math.max(Math.round(time), segment.start + MIN_DURATION);
    if (!track.main) {
      const following = track.segments[index + 1];
      if (following) end = Math.min(end, following.start);
    }
    const maxDuration = (limit - segment.sourceStart) / speed;
    segment.duration = Math.round(Math.min(end - segment.start, maxDuration));
  }
  if (track.main) reflowMain(next);
  return next;
}

// Splits the given clips (default: every clip under the playhead on unlocked
// tracks) at `time`.
export function splitAt(project, time, segmentIds = null) {
  const next = clone(project);
  const at = Math.round(time);
  let changed = false;
  for (const track of next.tracks) {
    if (track.locked) continue;
    const out = [];
    for (const segment of track.segments) {
      const inside = at > segment.start + MIN_DURATION / 2 && at < segmentEnd(segment) - MIN_DURATION / 2;
      if (!inside || (segmentIds && !segmentIds.includes(segment.id))) {
        out.push(segment);
        continue;
      }
      changed = true;
      const firstDuration = at - segment.start;
      const second = structuredClone(segment);
      second.id = `${segment.id.split("~")[0]}~${Math.random().toString(36).slice(2, 8)}`;
      second.start = at;
      second.duration = segment.duration - firstDuration;
      second.sourceStart = segment.sourceStart + Math.round(firstDuration * (segment.speed || 1));
      second.fadeIn = 0;
      second.animations && (second.animations.in = null);
      segment.duration = firstDuration;
      segment.fadeOut = 0;
      segment.transition = null;
      segment.animations && (segment.animations.out = null);
      // Keyframes stay on whichever half contains them, re-based to that half.
      const keyframes = segment.keyframes || {};
      segment.keyframes = {};
      second.keyframes = {};
      for (const [property, list] of Object.entries(keyframes)) {
        const firstList = list.filter((key) => key.t <= firstDuration);
        const secondList = list.filter((key) => key.t >= firstDuration).map((key) => ({ ...key, t: key.t - firstDuration }));
        if (firstList.length) segment.keyframes[property] = firstList;
        if (secondList.length) second.keyframes[property] = secondList;
      }
      out.push(segment, second);
    }
    track.segments = out;
  }
  if (!changed) return project;
  reflowMain(next);
  return next;
}

export function deleteSegments(project, segmentIds, { ripple = true } = {}) {
  const ids = new Set(segmentIds);
  const next = clone(project);
  for (const track of next.tracks) {
    if (track.locked) continue;
    if (!ripple && track.main) {
      // Without ripple a gap would appear; the main track cannot hold gaps,
      // so it ripples anyway.
    }
    track.segments = track.segments.filter((segment) => !ids.has(segment.id));
  }
  reflowMain(next);
  pruneTracks(next);
  return next;
}

// Shallow-merges `patch` into a clip; nested plain objects (transform, adjust,
// animations, ...) are merged one level deep.
export function updateSegment(project, segmentId, patch) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found) return project;
  const { track, segment } = found;
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === "object" && !Array.isArray(value) && segment[key] && typeof segment[key] === "object" && !Array.isArray(segment[key])) {
      segment[key] = { ...segment[key], ...value };
    } else {
      segment[key] = value;
    }
  }
  if ("duration" in patch) segment.duration = Math.max(MIN_DURATION, Math.round(segment.duration));
  if (!track.main) {
    sortTrack(track);
  }
  reflowMain(next);
  return next;
}

export function updateMaterial(project, materialId, patch) {
  const next = clone(project);
  if (!next.materials[materialId]) return project;
  next.materials[materialId] = { ...next.materials[materialId], ...patch };
  return next;
}

// Speed change keeps the source span and changes the clip length.
export function setSpeed(project, segmentId, speed) {
  const found = findSegment(project, segmentId);
  if (!found) return project;
  const value = Math.min(100, Math.max(0.1, Number(speed) || 1));
  const span = found.segment.duration * (found.segment.speed || 1);
  let next = updateSegment(project, segmentId, { speed: value, duration: Math.round(span / value) });
  const moved = findSegment(next, segmentId);
  if (!moved.track.main) {
    // Keep it from running into the next clip on a free track.
    const following = moved.track.segments[moved.index + 1];
    if (following && segmentEnd(moved.segment) > following.start) {
      next = moveSegment(next, segmentId, { start: moved.segment.start, trackId: moved.track.id });
    }
  }
  return next;
}

// Inserts a still of the frame under `time` (default 3 s) and splits the clip
// around it, as "freeze frame" does in an editor.
export function freezeFrame(project, segmentId, time, length = 3 * US) {
  const found = findSegment(project, segmentId);
  if (!found) return project;
  const { segment } = found;
  if (time <= segment.start || time >= segmentEnd(segment)) return project;
  let next = splitAt(project, time, [segmentId]);
  const afterSplit = findSegment(next, segmentId);
  next = clone(next);
  const track = next.tracks.find((item) => item.id === afterSplit.track.id);
  const index = track.segments.findIndex((item) => item.id === segmentId);
  const base = track.segments[index];
  const still = structuredClone(base);
  still.id = `${base.id.split("~")[0]}~frz${Math.random().toString(36).slice(2, 6)}`;
  still.freeze = true;
  still.sourceStart = base.sourceStart + Math.round(base.duration * (base.speed || 1));
  still.start = segmentEnd(base);
  still.duration = length;
  still.speed = 1;
  still.volume = 0;
  still.transition = null;
  still.keyframes = {};
  track.segments.splice(index + 1, 0, still);
  if (!track.main) {
    // Push later clips on a free track to make room.
    for (let i = index + 2; i < track.segments.length; i += 1) track.segments[i].start += length;
  }
  reflowMain(next);
  return next;
}

export function duplicateSegment(project, segmentId) {
  const found = findSegment(project, segmentId);
  if (!found) return { project, segmentId: null };
  const next = clone(project);
  const track = next.tracks.find((item) => item.id === found.track.id);
  const copy = structuredClone(found.segment);
  copy.id = `${found.segment.id.split("~")[0]}~dup${Math.random().toString(36).slice(2, 6)}`;
  if (track.main) {
    track.segments.splice(found.index + 1, 0, copy);
  } else {
    copy.start = segmentEnd(found.segment);
    const target = freeTrack(next, track.kind, copy.start, segmentEnd(copy), { preferId: track.id });
    target.segments.push(copy);
    sortTrack(target);
  }
  reflowMain(next);
  return { project: next, segmentId: copy.id };
}

export function setTrack(project, trackId, patch) {
  const next = clone(project);
  const track = next.tracks.find((item) => item.id === trackId);
  if (!track) return project;
  Object.assign(track, patch);
  return next;
}

export function addMarker(project, time, label = "", color = "#f5a623") {
  const next = clone(project);
  next.markers.push({ id: `mk_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, time: Math.round(time), label, color });
  next.markers.sort((a, b) => a.time - b.time);
  return next;
}

export function setCanvas(project, patch) {
  const next = clone(project);
  next.canvas = { ...next.canvas, ...patch };
  return next;
}

// Times a dragged edge or clip can snap to: clip edges, the playhead, markers, 0.
export function snapPoints(project, { exclude = [], playhead = null } = {}) {
  const skip = new Set(exclude);
  const points = [0];
  for (const track of project.tracks) {
    for (const segment of track.segments) {
      if (skip.has(segment.id)) continue;
      points.push(segment.start, segmentEnd(segment));
    }
  }
  for (const marker of project.markers) points.push(marker.time);
  if (playhead != null) points.push(playhead);
  return [...new Set(points)].sort((a, b) => a - b);
}

export function snap(time, points, threshold) {
  let best = time;
  let distance = threshold;
  for (const point of points) {
    const d = Math.abs(point - time);
    if (d <= distance) {
      distance = d;
      best = point;
    }
  }
  return best;
}
