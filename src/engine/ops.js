// Timeline operations. Every function takes a project and returns a new one;
// the input is never mutated, so undo is a stack of snapshots.
//
// Rules:
// - The main track is magnetic by default: its clips sit end to end from 0
//   with no gaps. A transition on a clip makes the next clip start
//   `transition.duration` earlier, so the two overlap for the transition.
//   With project.mainMagnet === false clips stay where they are put, gaps
//   and all, and only overlaps are pushed apart.
// - Other tracks are free: clips go where they are dropped, never overlap on
//   one track, and a clip that would overlap moves to another track of the
//   same kind (a new one above if needed).
// - Tracks other than the main track are removed when they become empty.
// - Clips sharing a linkId (separated video and audio) move, split, trim,
//   change speed and delete together.

import { US, MAX_VIDEO_TRACKS, createTrack, createSegment, createMaterial, segmentEnd, findSegment, mainTrack, projectDuration, uid } from "./project.js";
import { retime, edgeSpeeds, sourceTimeAt, curveAverage, expandCompound, composeTransform } from "./resolve.js";
import { shiftKeys, scaleKeys, moveKeys, setEaseAt, removeKeysAt } from "./keyframes.js";
import { applyLinkage } from "./linkage.js";

export const MIN_DURATION = Math.round(US / 30);
export const MIN_RAMP_DURATION = US / 10;
export const FREEZE_DURATION = 3 * US;
const TOUCH = 1000; // µs: closer than this counts as touching

function clone(project) {
  const next = structuredClone(project);
  next.updatedAt = Date.now();
  return next;
}

function isVisualKind(kind) {
  return kind === "video" || kind === "image" || kind === "compound";
}

function trackKindFor(materialKind) {
  if (isVisualKind(materialKind)) return "video";
  if (materialKind === "transition") return null;
  return materialKind;
}

function newSegmentId(id, tag = "") {
  return `${id.split("~")[0].split("/").pop()}~${tag}${Math.random().toString(36).slice(2, 8)}`;
}

export function magnetOn(project) {
  return project.mainMagnet !== false;
}

// The most source time a segment may use, or Infinity for stills and generated material.
export function sourceLimit(material) {
  if (!material) return Infinity;
  if (material.kind === "video" || material.kind === "audio" || material.kind === "compound") return material.duration || Infinity;
  return Infinity;
}

function transitionOverlap(segment, next) {
  if (!segment.transition) return 0;
  return Math.max(0, Math.round(Math.min(segment.transition.duration, segment.duration / 2, next.duration / 2)));
}

export function reflowMain(project) {
  const track = mainTrack(project);
  if (!track) return project;
  if (!magnetOn(project)) return reflowFree(project, track);
  let time = 0;
  track.segments.forEach((segment, index) => {
    segment.start = time;
    const next = track.segments[index + 1];
    const overlap = next ? transitionOverlap(segment, next) : 0;
    if (segment.transition && !next) segment.transition = null;
    time = segmentEnd(segment) - overlap;
  });
  return project;
}

// Magnet off: keep positions, keep touching clips touching (so transitions
// still overlap), and push apart anything that now collides.
function reflowFree(project, track) {
  const segments = [...track.segments].sort((a, b) => a.start - b.start);
  const original = segments.map((s) => ({ start: s.start, end: segmentEnd(s) }));
  if (segments.length) segments[0].start = Math.max(0, segments[0].start);
  for (let i = 1; i < segments.length; i += 1) {
    const previous = segments[i - 1];
    const segment = segments[i];
    if (original[i].start - original[i - 1].end <= TOUCH) {
      segment.start = segmentEnd(previous) - transitionOverlap(previous, segment);
    } else {
      previous.transition = null;
      segment.start = Math.max(segment.start, segmentEnd(previous));
    }
  }
  if (segments.length) segments[segments.length - 1].transition = null;
  track.segments = segments;
  return project;
}

function pruneTracks(project) {
  project.tracks = project.tracks.filter((track) => track.main || track.segments.length > 0);
  return project;
}

function overlaps(track, start, end, ignoreId) {
  return track.segments.some((segment) => segment.id !== ignoreId && segment.start < end && segmentEnd(segment) > start);
}

export function videoTrackCount(project) {
  return project.tracks.filter((track) => track.kind === "video").length;
}

function insertTrack(project, kind) {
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

// Finds a track of `kind` free over [start, end), preferring `preferId`, or
// makes a new one. New visual tracks go just above the main track; other
// kinds above every video track (text and stickers on top, audio at the
// bottom), as an editor's timeline shows them. Null when the video track
// limit is reached.
function freeTrack(project, kind, start, end, { preferId, ignoreId } = {}) {
  const preferred = preferId && project.tracks.find((track) => track.id === preferId);
  if (preferred && preferred.kind === kind && !preferred.main && !preferred.locked && !overlaps(preferred, start, end, ignoreId)) return preferred;
  const candidates = project.tracks.filter((track) => track.kind === kind && !track.main && !track.locked);
  // Search from the track nearest the main track outward.
  const ordered = kind === "audio" ? candidates : [...candidates].reverse();
  for (const track of ordered) if (!overlaps(track, start, end, ignoreId)) return track;
  if (kind === "video" && videoTrackCount(project) >= MAX_VIDEO_TRACKS) return null;
  return insertTrack(project, kind);
}

function sortTrack(track) {
  track.segments.sort((a, b) => a.start - b.start);
}

// ------------------------------------------------------------ linked clips

// The ids plus every clip linked to them (linkId), and grouped with them
// (groupId) unless `groups` is off.
export function expandSelection(project, ids, { groups = true } = {}) {
  const selected = new Set(ids);
  const all = project.tracks.flatMap((track) => track.segments);
  let size = -1;
  while (size !== selected.size) {
    size = selected.size;
    const links = new Set();
    const grouped = new Set();
    for (const s of all) {
      if (!selected.has(s.id)) continue;
      if (s.linkId) links.add(s.linkId);
      if (groups && s.groupId) grouped.add(s.groupId);
    }
    for (const s of all) if ((s.linkId && links.has(s.linkId)) || (s.groupId && grouped.has(s.groupId))) selected.add(s.id);
  }
  return [...selected];
}

function linkedMates(project, segment) {
  if (!segment.linkId) return [];
  return project.tracks.flatMap((track) => (track.locked ? [] : track.segments)).filter((s) => s.linkId === segment.linkId && s.id !== segment.id);
}

// Keeps separated audio under its video when the main track ripples.
function syncLinked(original, next) {
  const main = mainTrack(next);
  const before = new Map(original.tracks.flatMap((t) => t.segments).map((s) => [s.id, s]));
  const deltas = new Map();
  for (const segment of main?.segments || []) {
    const old = segment.linkId && before.get(segment.id);
    if (old && old.start !== segment.start) deltas.set(segment.linkId, segment.start - old.start);
  }
  if (!deltas.size) return next;
  const displaced = [];
  for (const track of next.tracks) {
    if (track.main || track.locked) continue;
    let touched = false;
    for (const segment of track.segments) {
      const old = deltas.has(segment.linkId) && before.get(segment.id);
      if (!old) continue;
      segment.start = Math.max(0, old.start + deltas.get(segment.linkId));
      touched = true;
    }
    if (!touched) continue;
    sortTrack(track);
    for (let i = track.segments.length - 1; i > 0; i -= 1) {
      if (track.segments[i].start < segmentEnd(track.segments[i - 1]) - TOUCH) {
        const moving = track.segments[i].linkId && deltas.has(track.segments[i].linkId) ? i : i - 1;
        displaced.push({ kind: track.kind, segment: track.segments.splice(moving, 1)[0] });
      }
    }
  }
  for (const { kind, segment } of displaced) {
    const track = freeTrack(next, kind, segment.start, segmentEnd(segment)) || insertTrack(next, kind);
    track.segments.push(segment);
    sortTrack(track);
  }
  return next;
}

// Every edit ends here: ripple the main track, keep linked clips aligned and
// drop empty tracks.
function finish(original, next) {
  reflowMain(next);
  syncLinked(original, next);
  pruneTracks(next);
  return next;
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
  const timed = material.kind === "video" || material.kind === "audio" || material.kind === "compound";
  const length = Math.max(MIN_DURATION, Math.round(duration ?? (timed ? material.duration : 5 * US)));
  const segment = createSegment(material, { duration: length, ...fields });
  const main = mainTrack(next);
  let onMain = kind === "video" && !overlay && (!trackId || trackId === main.id);
  if (onMain && !magnetOn(next)) {
    const last = main.segments.reduce((end, s) => Math.max(end, segmentEnd(s)), 0);
    segment.start = at == null ? last : Math.max(0, Math.round(at));
    onMain = !overlaps(main, segment.start, segmentEnd(segment));
    if (onMain) main.segments.push(segment);
  } else if (onMain) {
    const index = at == null ? main.segments.length : mainInsertIndex(main, at);
    main.segments.splice(index, 0, segment);
  }
  if (onMain) {
    reflowMain(next);
    syncLinked(project, next);
  } else {
    segment.start = Math.max(0, Math.round(at ?? segment.start ?? 0));
    const track = freeTrack(next, kind, segment.start, segment.start + length, { preferId: trackId });
    if (!track) throw new Error(`A project can hold ${MAX_VIDEO_TRACKS} video tracks.`);
    track.segments.push(segment);
    sortTrack(track);
  }
  return { project: next, segmentId: segment.id };
}

// Moves a clip. On a magnetic main track `start` is the drop point and the
// move reorders; elsewhere it places the clip at `start` on `trackId` (or
// another free track of that kind). A clip may move between the main track
// and an overlay video track.
export function moveSegment(project, segmentId, { start, trackId = null }) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found) return project;
  const { track: from, segment } = found;
  if (from.locked) return project;
  let target = trackId ? next.tracks.find((track) => track.id === trackId) : from;
  if (!target || target.locked) return project;
  const material = next.materials[segment.materialId];
  const kind = trackKindFor(material?.kind) || from.kind;
  if (target.kind !== kind) return project;
  from.segments = from.segments.filter((item) => item.id !== segmentId);
  if (target.main && magnetOn(next)) {
    segment.transition = segment.transition || null;
    const index = mainInsertIndex(target, start);
    target.segments.splice(index, 0, segment);
  } else {
    segment.transition = null;
    segment.start = Math.max(0, Math.round(start));
    if (target.main && !overlaps(target, segment.start, segmentEnd(segment))) {
      target.segments.push(segment);
    } else {
      if (target.main) target = null; // no room on a free main track
      const track = freeTrack(next, kind, segment.start, segmentEnd(segment), { preferId: target?.id, ignoreId: segmentId });
      if (!track) return project;
      track.segments.push(segment);
      sortTrack(track);
    }
  }
  return finish(project, next);
}

// Moves several clips by `delta`. `primaryId` is the clip under the pointer:
// it goes to `trackId`, or to a new track with `newTrack`; the rest keep
// their tracks. On a magnetic main track moved clips are re-inserted together.
export function moveSegments(project, segmentIds, { primaryId = segmentIds[0], delta = 0, trackId = null, newTrack = false } = {}) {
  const primary = findSegment(project, primaryId);
  if (!primary || primary.track.locked) return project;
  if (segmentIds.length === 1 && !newTrack) {
    const target = project.tracks.find((t) => t.id === (trackId || primary.track.id));
    const drop = target?.main && magnetOn(project) ? primary.segment.duration / 2 : 0;
    return moveSegment(project, primaryId, { start: primary.segment.start + delta + drop, trackId: target?.id });
  }
  const next = clone(project);
  const moving = [];
  for (const track of next.tracks) {
    if (track.locked) continue;
    for (const segment of track.segments) if (segmentIds.includes(segment.id)) moving.push({ segment, track });
  }
  if (!moving.length) return project;
  const shift = Math.max(delta, -Math.min(...moving.map((m) => m.segment.start)));
  for (const track of next.tracks) track.segments = track.segments.filter((s) => !moving.some((m) => m.segment === s));
  const main = mainTrack(next);
  const fresh = new Map();
  const block = [];
  moving.sort((a, b) => (a.segment.id === primaryId ? -1 : b.segment.id === primaryId ? 1 : a.segment.start - b.segment.start));
  for (const { segment, track } of moving) {
    let target = track;
    if (segment.id === primaryId && trackId) {
      const wanted = next.tracks.find((t) => t.id === trackId);
      if (wanted && !wanted.locked && wanted.kind === track.kind) target = wanted;
    }
    const start = Math.max(0, Math.round(segment.start + shift));
    const toNewTrack = newTrack && segment.id === primaryId;
    segment.start = start;
    if (target.main && !toNewTrack && magnetOn(next)) {
      block.push(segment);
      continue;
    }
    segment.transition = segment.transition === undefined ? undefined : null;
    if (target.main && !toNewTrack && !overlaps(main, start, segmentEnd(segment))) {
      main.segments.push(segment);
      continue;
    }
    let destination;
    if (toNewTrack) {
      if (track.kind === "video" && videoTrackCount(next) >= MAX_VIDEO_TRACKS) return project;
      destination = insertTrack(next, track.kind);
      fresh.set(track.id, destination.id);
    } else {
      destination = freeTrack(next, track.kind, start, segmentEnd(segment), { preferId: target.main ? fresh.get(track.id) : target.id });
      if (!destination) return project;
    }
    destination.segments.push(segment);
    sortTrack(destination);
  }
  if (block.length) {
    block.sort((a, b) => a.start - b.start);
    main.segments.splice(mainInsertIndex(main, block[0].start + block[0].duration / 2), 0, ...block);
  }
  return finish(project, next);
}

// ------------------------------------------------------------------- trim

// How far (µs from the current start) each edge may go before the source runs out.
function sourceBounds(segment, material) {
  const limit = sourceLimit(material);
  if (segment.freeze || limit === Infinity) return { minFrom: -Infinity, maxTo: Infinity };
  const [first, last] = edgeSpeeds(segment);
  const head = Math.max(0, segment.sourceStart);
  const tail = Math.max(0, limit - segment.sourceStart - segment.duration * (segment.speed || 1));
  const before = segment.reverse ? tail : head;
  const after = segment.reverse ? head : tail;
  return { minFrom: -before / first, maxTo: segment.duration + after / last };
}

function applyWindow(segment, from, to) {
  const timing = retime(segment, from, to);
  Object.assign(segment, timing);
  if (from && segment.keyframes) segment.keyframes = shiftKeys(segment.keyframes, -from);
  if (from && segment.beats?.length) segment.beats = segment.beats.map((b) => b - from);
  if (segment.beats?.length) segment.beats = segment.beats.filter((b) => b >= 0 && b <= segment.duration);
  if (segment.fadeIn > segment.duration) segment.fadeIn = segment.duration;
  if (segment.fadeOut > segment.duration) segment.fadeOut = segment.duration;
}

// Trims one clip in place; returns how far the edge moved.
function trimOne(project, track, segment, edge, time) {
  const material = project.materials[segment.materialId];
  const { minFrom, maxTo } = sourceBounds(segment, material);
  const magnetic = track.main && magnetOn(project);
  const index = track.segments.indexOf(segment);
  if (edge === "left") {
    let from = Math.min(Math.round(time) - segment.start, segment.duration - MIN_DURATION);
    from = Math.max(from, Math.ceil(minFrom));
    if (!magnetic) {
      const previous = track.segments[index - 1];
      from = Math.max(from, -segment.start, previous ? Math.min(0, segmentEnd(previous) - segment.start) : -segment.start);
    }
    applyWindow(segment, from, segment.duration);
    // On the magnetic main track the clip keeps its position; only its length changes.
    if (!magnetic) segment.start = Math.max(0, segment.start + from);
    return from;
  }
  let to = Math.max(Math.round(time) - segment.start, MIN_DURATION);
  to = Math.min(to, Math.floor(maxTo));
  const following = track.segments[index + 1];
  if (!magnetic && following) {
    const overlap = track.main ? transitionOverlap(segment, following) : 0;
    to = Math.min(to, following.start - segment.start + overlap);
  }
  const moved = to - segment.duration;
  applyWindow(segment, 0, to);
  return moved;
}

// Drags one edge of a clip to `time` (timeline µs). The left edge also moves
// the source in point; both edges are limited by the source length. Linked
// clips with the same edge follow.
export function trimSegment(project, segmentId, edge, time) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found || found.track.locked) return project;
  const { track, segment } = found;
  const edgeOf = (s) => (edge === "left" ? s.start : segmentEnd(s));
  const mates = linkedMates(next, segment).filter((mate) => Math.abs(edgeOf(mate) - edgeOf(segment)) <= TOUCH);
  const delta = trimOne(next, track, segment, edge, time);
  for (const mate of mates) {
    const where = findSegment(next, mate.id);
    trimOne(next, where.track, mate, edge, edgeOf(mate) + delta);
  }
  return finish(project, next);
}

// Splits the given clips (default: every clip under the playhead on unlocked
// tracks) at `time`.
export function splitAt(project, time, segmentIds = null) {
  const next = clone(project);
  const at = Math.round(time);
  const only = segmentIds && expandSelection(next, segmentIds, { groups: false });
  let changed = false;
  for (const track of next.tracks) {
    if (track.locked) continue;
    const out = [];
    for (const segment of track.segments) {
      const inside = at > segment.start + MIN_DURATION / 2 && at < segmentEnd(segment) - MIN_DURATION / 2;
      if (!inside || (only && !only.includes(segment.id))) {
        out.push(segment);
        continue;
      }
      changed = true;
      const firstDuration = at - segment.start;
      const second = structuredClone(segment);
      const head = retime(segment, 0, firstDuration);
      const tail = retime(segment, firstDuration, segment.duration);
      second.id = newSegmentId(segment.id);
      Object.assign(second, tail, { start: at, fadeIn: 0 });
      if (second.linkId) second.linkId = `${segment.linkId.split(".")[0]}.${at.toString(36)}`;
      if (second.animations) second.animations.in = null;
      if (second.beats?.length) second.beats = second.beats.map((b) => b - firstDuration).filter((b) => b >= 0);
      if (segment.beats?.length) segment.beats = segment.beats.filter((b) => b < firstDuration);
      Object.assign(segment, head, { fadeOut: 0, transition: segment.transition === undefined ? undefined : null });
      if (segment.animations) segment.animations.out = null;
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
  return finish(project, next);
}

// What "Split" cuts at `time`: the selected clips there, else the main clip,
// else everything under the playhead.
export function splitTargets(project, time, selection = []) {
  const under = (s) => time > s.start && time < segmentEnd(s);
  const all = project.tracks.filter((t) => !t.locked).flatMap((t) => t.segments.filter(under).map((s) => ({ s, main: t.main })));
  const picked = all.filter(({ s }) => selection.includes(s.id));
  if (picked.length) return picked.map(({ s }) => s.id);
  const main = all.filter((item) => item.main);
  return (main.length ? main : all).map(({ s }) => s.id);
}

// "Delete left" / "Delete right": trims the clips under the playhead (the
// selected ones, else the main clip). Returns the project and where the
// playhead belongs afterwards.
export function deleteSide(project, segmentIds, time, side) {
  const targets = splitTargets(project, time, segmentIds);
  let next = project;
  const done = new Set();
  let playhead = time;
  for (const id of targets) {
    if (done.has(id)) continue;
    for (const linked of expandSelection(project, [id], { groups: false })) done.add(linked);
    const changed = trimSegment(next, id, side, time);
    if (changed === next) continue;
    next = changed;
    if (side === "left") playhead = findSegment(next, id).segment.start;
  }
  return { project: next, time: playhead };
}

export function deleteSegments(project, segmentIds, { ripple = true } = {}) {
  const ids = new Set(expandSelection(project, segmentIds, { groups: false }));
  const next = clone(project);
  for (const track of next.tracks) {
    if (track.locked) continue;
    if (!ripple && track.main) {
      // A magnetic main track cannot hold gaps, so it ripples anyway.
    }
    track.segments = track.segments.filter((segment) => !ids.has(segment.id));
  }
  return finish(project, next);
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
  return syncLinked(project, next);
}

export function updateMaterial(project, materialId, patch) {
  const next = clone(project);
  if (!next.materials[materialId]) return project;
  next.materials[materialId] = { ...next.materials[materialId], ...patch };
  return next;
}

// ------------------------------------------------------------------ speed

// Gives a clip (and its linked clips) new timing from `change(segment)`, then
// makes room for it.
function applyTiming(project, segmentId, change) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found || found.track.locked) return project;
  const targets = [found.segment, ...linkedMates(next, found.segment)];
  for (const segment of targets) {
    const timing = change(segment);
    if (!timing) return project;
    const factor = timing.duration / segment.duration;
    if (segment.keyframes) segment.keyframes = scaleKeys(segment.keyframes, factor);
    if (segment.beats?.length) segment.beats = segment.beats.map((b) => Math.round(b * factor));
    Object.assign(segment, timing);
    segment.fadeIn = Math.min(segment.fadeIn || 0, segment.duration);
    segment.fadeOut = Math.min(segment.fadeOut || 0, segment.duration);
  }
  // Keep it from running into the next clip on a free track.
  for (const segment of targets) {
    const { track, index } = findSegment(next, segment.id);
    const following = track.segments[index + 1];
    if (track.main || !following || segmentEnd(segment) <= following.start) continue;
    track.segments.splice(index, 1);
    const room = freeTrack(next, track.kind, segment.start, segmentEnd(segment), { preferId: track.id }) || insertTrack(next, track.kind);
    room.segments.push(segment);
    sortTrack(room);
  }
  return finish(project, next);
}

// Speed change keeps the source span and changes the clip length. A constant
// speed replaces any speed curve.
export function setSpeed(project, segmentId, speed) {
  const value = Math.min(100, Math.max(0.1, Number(speed) || 1));
  return applyTiming(project, segmentId, (segment) => {
    const span = segment.duration * (segment.speed || 1);
    return { speed: value, duration: Math.max(MIN_DURATION, Math.round(span / value)), speedCurve: null };
  });
}

// Curve speed: the clip keeps its source span and lasts span / average speed.
// Null returns the clip to 1x. Refused below 0.1 s.
export function setSpeedCurve(project, segmentId, curve) {
  return applyTiming(project, segmentId, (segment) => {
    const span = segment.duration * (segment.speed || 1);
    const average = curve ? curveAverage(curve) : 1;
    const duration = Math.round(span / average);
    if (curve && duration < MIN_RAMP_DURATION) return null;
    return { speed: average, duration, speedCurve: curve ? curve.map((p) => ({ t: p.t, v: p.v })) : null };
  });
}

// ----------------------------------------------------------------- freeze

// Inserts a still of the frame under `time` (default 3 s) and splits the clip
// around it, as "freeze frame" does in an editor.
export function freezeFrame(project, segmentId, time, length = FREEZE_DURATION) {
  const found = findSegment(project, segmentId);
  if (!found || found.track.locked) return project;
  const { segment } = found;
  if (time < segment.start || time >= segmentEnd(segment)) return project;
  const atStart = time - segment.start <= MIN_DURATION / 2;
  const frame = sourceTimeAt(segment, time);
  const split = atStart ? project : splitAt(project, time, [segmentId]);
  const next = clone(split);
  const track = next.tracks.find((item) => item.id === found.track.id);
  const index = track.segments.findIndex((item) => item.id === segmentId);
  const base = track.segments[index];
  const still = structuredClone(base);
  still.id = newSegmentId(base.id, "frz");
  Object.assign(still, {
    freeze: true,
    sourceStart: Math.max(0, frame),
    start: atStart ? base.start : segmentEnd(base),
    duration: length,
    speed: 1,
    speedCurve: null,
    reverse: false,
    volume: 0,
    fadeIn: 0,
    fadeOut: 0,
    transition: null,
    keyframes: {},
    beats: [],
  });
  delete still.linkId;
  delete still.audioDetached;
  const insertAt = atStart ? index : index + 1;
  track.segments.splice(insertAt, 0, still);
  if (!track.main) {
    // Push later clips on a free track to make room.
    for (let i = insertAt + 1; i < track.segments.length; i += 1) track.segments[i].start += length;
  }
  return finish(split, next);
}

// ------------------------------------------------------- duplicate / group

export function duplicateSegments(project, segmentIds) {
  const next = clone(project);
  const links = new Map();
  const groups = new Map();
  const renamed = (map, key, prefix) => map.get(key) || map.set(key, uid(prefix)).get(key);
  const ids = [];
  const picked = project.tracks.flatMap((t) => t.segments.filter((s) => segmentIds.includes(s.id)).map((s) => ({ s, trackId: t.id })));
  if (!picked.length) return { project, ids };
  // Duplicates of overlay clips land right after the whole selection.
  const offset = Math.max(...picked.map(({ s }) => segmentEnd(s))) - Math.min(...picked.map(({ s }) => s.start));
  for (const { s, trackId } of picked) {
    const track = next.tracks.find((item) => item.id === trackId);
    const copy = structuredClone(s);
    copy.id = newSegmentId(s.id, "dup");
    if (copy.linkId) copy.linkId = renamed(links, copy.linkId, "lnk");
    if (copy.groupId) copy.groupId = renamed(groups, copy.groupId, "grp");
    if (track.main && magnetOn(next)) {
      const index = track.segments.findIndex((item) => item.id === s.id);
      track.segments.splice(index + 1, 0, copy);
    } else if (track.main) {
      copy.start = segmentEnd(s);
      const index = track.segments.findIndex((item) => item.id === s.id);
      track.segments.splice(index + 1, 0, copy);
    } else {
      copy.start = s.start + offset;
      const target = freeTrack(next, track.kind, copy.start, segmentEnd(copy), { preferId: track.id });
      if (!target) continue;
      target.segments.push(copy);
      sortTrack(target);
    }
    ids.push(copy.id);
  }
  return { project: finish(project, next), ids };
}

export function duplicateSegment(project, segmentId) {
  const result = duplicateSegments(project, [segmentId]);
  return { project: result.project, segmentId: result.ids[0] ?? null };
}

export function groupSegments(project, segmentIds) {
  const ids = new Set(expandSelection(project, segmentIds));
  if (ids.size < 2) return project;
  const next = clone(project);
  const groupId = uid("grp");
  for (const track of next.tracks) for (const segment of track.segments) if (ids.has(segment.id)) segment.groupId = groupId;
  return next;
}

export function ungroupSegments(project, segmentIds) {
  const groups = new Set(segmentIds.map((id) => findSegment(project, id)?.segment.groupId).filter(Boolean));
  if (!groups.size) return project;
  const next = clone(project);
  for (const track of next.tracks) for (const segment of track.segments) if (groups.has(segment.groupId)) delete segment.groupId;
  return next;
}

// -------------------------------------------------------- video and audio

export function canDetachAudio(project, segmentId) {
  const found = findSegment(project, segmentId);
  const material = found && project.materials[found.segment.materialId];
  return Boolean(material && found.track.kind === "video" && !found.track.locked && material.kind === "video" && material.hasAudio !== false && !found.segment.audioDetached && !found.segment.freeze);
}

// Puts a video clip's sound on its own audio track, linked to the picture.
export function detachAudio(project, segmentId) {
  if (!canDetachAudio(project, segmentId)) return project;
  const next = clone(project);
  const { segment } = findSegment(next, segmentId);
  const video = next.materials[segment.materialId];
  let audio = Object.values(next.materials).find((m) => m.kind === "audio" && m.extractedFrom === video.id);
  if (!audio) {
    audio = createMaterial("audio", {
      name: video.name, path: video.path, proxyPath: video.proxyPath || null, url: video.url || null,
      duration: video.duration, extractedFrom: video.id, imported: false,
    });
    next.materials[audio.id] = audio;
  }
  const linkId = segment.linkId || uid("lnk");
  const fields = {};
  for (const key of ["start", "duration", "sourceStart", "speed", "speedCurve", "reverse", "volume", "fadeIn", "fadeOut", "voiceEffect", "denoise", "normalize", "pitch", "keepPitch", "beats", "groupId", "disabled"]) {
    if (segment[key] !== undefined) fields[key] = structuredClone(segment[key]);
  }
  const volumeKeys = segment.keyframes?.volume;
  const sound = createSegment(audio, { ...fields, linkId, keyframes: volumeKeys ? { volume: structuredClone(volumeKeys) } : {} });
  const track = freeTrack(next, "audio", sound.start, segmentEnd(sound));
  track.segments.push(sound);
  sortTrack(track);
  segment.linkId = linkId;
  segment.audioDetached = true;
  segment.detachedVolume = segment.volume ?? 1;
  segment.volume = 0;
  if (volumeKeys) delete segment.keyframes.volume;
  return next;
}

// "Restore audio": the separated clip goes and the video is heard again.
export function restoreAudio(project, segmentId) {
  const found = findSegment(project, segmentId);
  if (!found?.segment.audioDetached) return project;
  const next = clone(project);
  const { segment } = findSegment(next, segmentId);
  const sameSource = (s) => segment.linkId && s.linkId === segment.linkId && next.materials[s.materialId]?.extractedFrom === segment.materialId;
  for (const track of next.tracks) {
    const sound = track.segments.find(sameSource);
    if (sound?.keyframes?.volume) segment.keyframes = { ...segment.keyframes, volume: sound.keyframes.volume };
    track.segments = track.segments.filter((s) => !sameSource(s));
  }
  segment.volume = segment.detachedVolume ?? 1;
  delete segment.audioDetached;
  delete segment.detachedVolume;
  if (!next.tracks.some((t) => t.segments.some((s) => s.id !== segment.id && s.linkId === segment.linkId))) delete segment.linkId;
  return finish(project, next);
}

export function unlinkSegments(project, segmentIds) {
  const links = new Set(segmentIds.map((id) => findSegment(project, id)?.segment.linkId).filter(Boolean));
  if (!links.size) return project;
  const next = clone(project);
  for (const track of next.tracks) for (const segment of track.segments) if (links.has(segment.linkId)) delete segment.linkId;
  return next;
}

export function canLink(project, segmentIds) {
  const kinds = segmentIds.map((id) => findSegment(project, id)?.track.kind);
  return kinds.includes("video") && kinds.includes("audio");
}

export function linkSegments(project, segmentIds) {
  if (!canLink(project, segmentIds)) return project;
  const next = clone(project);
  const linkId = uid("lnk");
  for (const id of segmentIds) {
    const found = findSegment(next, id);
    if (found && (found.track.kind === "video" || found.track.kind === "audio")) found.segment.linkId = linkId;
  }
  return next;
}

// ------------------------------------------------------------ clip states

export function setClipColor(project, segmentIds, color) {
  const next = clone(project);
  for (const id of segmentIds) {
    const found = findSegment(next, id);
    if (!found) continue;
    if (color) found.segment.color = color;
    else delete found.segment.color;
  }
  return next;
}

// Hide clip / show clip. With no value: hide if any is visible.
export function toggleDisabled(project, segmentIds, disabled = null) {
  const found = segmentIds.map((id) => findSegment(project, id)).filter((f) => f && !f.track.locked);
  if (!found.length) return project;
  const value = disabled ?? found.some((f) => !f.segment.disabled);
  const next = clone(project);
  for (const f of found) {
    const { segment } = findSegment(next, f.segment.id);
    if (value) segment.disabled = true;
    else delete segment.disabled;
  }
  return next;
}

// Swaps a clip's media, keeping its timing and effects. `sourceStart` picks
// where the new media starts; media that is too short shortens the clip.
export function replaceClip(project, segmentId, materialId, { sourceStart = 0 } = {}) {
  const found = findSegment(project, segmentId);
  const material = project.materials[materialId];
  if (!found || !material || found.track.locked || trackKindFor(material.kind) !== found.track.kind) return project;
  const next = clone(project);
  const { track, segment } = findSegment(next, segmentId);
  const speed = segment.speed || 1;
  const limit = sourceLimit(material);
  const need = Math.round(segment.duration * speed);
  segment.materialId = materialId;
  segment.freeze = false;
  segment.sourceStart = 0;
  if (limit !== Infinity) {
    if (limit < need) {
      segment.duration = Math.max(MIN_DURATION, Math.round(limit / speed));
    } else {
      segment.sourceStart = Math.max(0, Math.min(Math.round(sourceStart), limit - need));
    }
  }
  if (segment.beats) segment.beats = [];
  if (segment.audioDetached) {
    segment.volume = segment.detachedVolume ?? 1;
    delete segment.audioDetached;
    delete segment.detachedVolume;
  }
  delete segment.linkId;
  if (!track.main) sortTrack(track);
  return finish(project, next);
}

// -------------------------------------------------------------- keyframes

// Edits the keys of a clip; `paths` null means every animated property.
function editKeys(project, segmentId, fn) {
  const found = findSegment(project, segmentId);
  if (!found || found.track.locked) return project;
  const next = clone(project);
  const { segment } = findSegment(next, segmentId);
  segment.keyframes = fn(segment);
  return next;
}

export function moveKeyframes(project, segmentId, paths, from, to) {
  return editKeys(project, segmentId, (s) => moveKeys(s.keyframes, paths, from, Math.min(s.duration, Math.max(0, to))));
}

export function setKeyframeEase(project, segmentId, paths, t, ease) {
  return editKeys(project, segmentId, (s) => setEaseAt(s.keyframes, paths, t, ease));
}

export function removeKeyframes(project, segmentId, paths, t) {
  return editKeys(project, segmentId, (s) => removeKeysAt(s.keyframes, paths, t));
}

// --------------------------------------------------------- compound clips

export function isCompoundSegment(project, segmentId) {
  const found = findSegment(project, segmentId);
  return Boolean(found && project.materials[found.segment.materialId]?.kind === "compound");
}

// Folds the clips (with their linked and grouped partners) into one clip that
// holds its own timeline.
export function createCompound(project, segmentIds) {
  const ids = new Set(expandSelection(project, segmentIds));
  const next = clone(project);
  const picked = [];
  for (const track of next.tracks) {
    if (track.locked) continue;
    for (const segment of track.segments) if (ids.has(segment.id)) picked.push({ track, segment });
  }
  if (!picked.length) return { project, segmentId: null };
  const start = Math.min(...picked.map((p) => p.segment.start));
  const end = Math.max(...picked.map((p) => segmentEnd(p.segment)));
  const main = mainTrack(next);
  const onMain = picked.filter((p) => p.track === main).map((p) => p.segment);
  const mainIndex = onMain.length ? main.segments.indexOf(onMain[0]) : -1;
  const lastMain = onMain[onMain.length - 1];
  const exit = lastMain?.transition ?? null; // the transition out of the block

  const inner = [];
  for (const track of next.tracks) {
    const segments = picked.filter((p) => p.track === track).map((p) => ({ ...structuredClone(p.segment), start: p.segment.start - start }));
    if (!segments.length && !track.main) continue;
    if (track.main && segments.length) segments[segments.length - 1].transition = null;
    inner.push({ ...createTrack(track.kind, { main: track.main }), muted: track.muted, hidden: track.hidden, segments });
  }
  let cursor = 0;
  let gaps = false;
  for (const segment of inner.find((t) => t.main)?.segments || []) {
    if (segment.start > cursor + TOUCH) gaps = true;
    cursor = segmentEnd(segment);
  }
  const count = Object.values(next.materials).filter((m) => m.kind === "compound").length;
  const material = createMaterial("compound", {
    name: `Compound clip${count + 1}`,
    duration: end - start,
    width: next.canvas.width,
    height: next.canvas.height,
    hasAudio: true,
    timeline: { tracks: inner, markers: [], mainMagnet: !gaps && magnetOn(next) },
  });
  next.materials[material.id] = material;
  const compound = createSegment(material, { start, duration: end - start });

  const videoHost = picked.find((p) => p.track.kind === "video" && !p.track.main)?.track.id;
  for (const track of next.tracks) track.segments = track.segments.filter((s) => !ids.has(s.id) || track.locked);
  if (mainIndex >= 0) {
    compound.transition = exit;
    if (!magnetOn(next)) compound.start = Math.min(...onMain.map((s) => s.start));
    main.segments.splice(mainIndex, 0, compound);
  } else {
    const track = freeTrack(next, "video", start, end, { preferId: videoHost });
    if (!track) return { project, segmentId: null };
    track.segments.push(compound);
    sortTrack(track);
  }
  return { project: finish(project, next), segmentId: compound.id };
}

// "Undo compound clip": the inner clips return to the timeline.
export function breakCompound(project, segmentId) {
  const found = findSegment(project, segmentId);
  if (!found || found.track.locked || !isCompoundSegment(project, segmentId)) return { project, ids: [] };
  const next = clone(project);
  const { track, segment, index } = findSegment(next, segmentId);
  const inside = expandCompound(next, segment);
  track.segments.splice(index, 1);
  const ids = [];
  const trackFor = new Map(); // inner track → new track
  const toMain = [];
  for (const item of inside) {
    const copy = structuredClone(item.segment);
    copy.id = newSegmentId(item.segment.id, "u");
    if (copy.transform && segment.transform) copy.transform = composeTransform(segment.transform, copy.transform, next.canvas);
    if (copy.opacity != null) copy.opacity *= segment.opacity ?? 1;
    ids.push(copy.id);
    if (track.main && item.track.main) {
      toMain.push(copy);
      continue;
    }
    const kind = item.track.kind;
    let target = trackFor.get(item.track.id);
    if (!target || overlaps(target, copy.start, segmentEnd(copy))) {
      target = freeTrack(next, kind, copy.start, segmentEnd(copy)) || insertTrack(next, kind);
      trackFor.set(item.track.id, target);
    }
    copy.transition = copy.transition === undefined ? undefined : null;
    target.segments.push(copy);
    sortTrack(target);
  }
  if (toMain.length) {
    const tail = toMain[toMain.length - 1];
    tail.transition = segment.transition || null;
    track.segments.splice(index, 0, ...toMain);
  }
  return { project: finish(project, next), ids };
}

// Shows a compound clip's own timeline in place of the current one. The
// timeline left behind waits in project.compoundStack until closeCompound.
export function openCompound(project, segmentId) {
  if (!isCompoundSegment(project, segmentId)) return project;
  const next = clone(project);
  const material = next.materials[findSegment(next, segmentId).segment.materialId];
  next.compoundStack = [...(next.compoundStack || []), { materialId: material.id, tracks: next.tracks, markers: next.markers, mainMagnet: next.mainMagnet }];
  next.tracks = material.timeline.tracks;
  next.markers = material.timeline.markers || [];
  next.mainMagnet = material.timeline.mainMagnet;
  return next;
}

export function closeCompound(project) {
  if (!project.compoundStack?.length) return project;
  const next = clone(project);
  const parent = next.compoundStack.pop();
  const material = next.materials[parent.materialId];
  const oldLength = material.duration;
  material.timeline = { tracks: next.tracks, markers: next.markers, mainMagnet: next.mainMagnet };
  material.duration = Math.max(MIN_DURATION, projectDuration(next));
  next.tracks = parent.tracks;
  next.markers = parent.markers;
  next.mainMagnet = parent.mainMagnet;
  if (!next.compoundStack.length) delete next.compoundStack;
  const before = structuredClone(next);
  for (const track of next.tracks) {
    track.segments.forEach((segment, i) => {
      if (segment.materialId !== material.id || material.duration === oldLength) return;
      const speed = segment.speed || 1;
      const whole = segment.sourceStart === 0 && Math.abs(segment.duration * speed - oldLength) <= TOUCH * 2;
      const available = Math.max(MIN_DURATION, (material.duration - segment.sourceStart) / speed);
      let duration = Math.round(whole ? available : Math.min(segment.duration, available));
      const following = track.segments[i + 1];
      if (!track.main && following) duration = Math.min(duration, following.start - segment.start);
      segment.duration = duration;
    });
  }
  return applyLinkage(before, finish(before, next));
}

// The project as it looks from the outermost timeline (for export).
export function rootProject(project) {
  let next = project;
  while (next.compoundStack?.length) next = closeCompound(next);
  return next;
}

// Names of the compound clips entered, outermost first.
export function compoundPath(project) {
  return (project.compoundStack || []).map((level) => project.materials[level.materialId]?.name || "Compound clip");
}

// ------------------------------------------------------- tracks, markers

export function setTrack(project, trackId, patch) {
  const next = clone(project);
  const track = next.tracks.find((item) => item.id === trackId);
  if (!track) return project;
  Object.assign(track, patch);
  return next;
}

// Mute, hide or lock every track at once.
export function setAllTracks(project, patch) {
  const next = clone(project);
  for (const track of next.tracks) Object.assign(track, patch);
  return next;
}

// Turning the magnet on closes the main track's gaps.
export function setMainMagnet(project, on) {
  if (magnetOn(project) === on) return project;
  const next = clone(project);
  next.mainMagnet = on;
  if (on) {
    const main = mainTrack(next);
    sortTrack(main);
  }
  return finish(project, next);
}

export const MARKER_COLORS = ["#f5a623", "#4dd2ff", "#7ed321", "#ff4d4d", "#bd10e0", "#7c6cff", "#f8e71c", "#ff7fa8"];

export function addMarker(project, time, label = "", color = MARKER_COLORS[0], note = "") {
  const next = clone(project);
  next.markers.push({ id: uid("mk"), time: Math.round(time), label, color, note });
  next.markers.sort((a, b) => a.time - b.time);
  return next;
}

export function updateMarker(project, markerId, patch) {
  const next = clone(project);
  const marker = next.markers.find((m) => m.id === markerId);
  if (!marker) return project;
  Object.assign(marker, patch);
  marker.time = Math.max(0, Math.round(marker.time));
  next.markers.sort((a, b) => a.time - b.time);
  return next;
}

export function removeMarker(project, markerId) {
  const next = clone(project);
  next.markers = next.markers.filter((m) => m.id !== markerId);
  return next;
}

export function clearMarkers(project) {
  if (!project.markers.length) return project;
  const next = clone(project);
  next.markers = [];
  return next;
}

export function setCanvas(project, patch) {
  const next = clone(project);
  next.canvas = { ...next.canvas, ...patch };
  return next;
}

// ---------------------------------------------------------- times, ranges

// Every clip edge, for jumping between cuts.
export function cutPoints(project) {
  const points = project.tracks.flatMap((t) => t.segments.flatMap((s) => [s.start, segmentEnd(s)]));
  return [...new Set(points)].sort((a, b) => a - b);
}

export function rangeOfSegments(project, segmentIds) {
  const found = segmentIds.map((id) => findSegment(project, id)?.segment).filter(Boolean);
  if (!found.length) return null;
  return { start: Math.min(...found.map((s) => s.start)), end: Math.max(...found.map(segmentEnd)) };
}

// The part of the timeline an export covers: the I/O range, or everything.
export function exportRange(project, range) {
  const duration = projectDuration(project);
  const start = Math.min(duration, Math.max(0, range?.start ?? 0));
  const end = Math.min(duration, Math.max(0, range?.end ?? duration));
  return end > start ? { start, end } : { start: 0, end: duration };
}

// Times a dragged edge or clip can snap to: clip edges, the playhead, markers,
// beats, 0.
export function snapPoints(project, { exclude = [], playhead = null } = {}) {
  const skip = new Set(exclude);
  const points = [0];
  for (const track of project.tracks) {
    for (const segment of track.segments) {
      if (skip.has(segment.id)) continue;
      points.push(segment.start, segmentEnd(segment));
      for (const beat of segment.beats || []) points.push(segment.start + beat);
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
