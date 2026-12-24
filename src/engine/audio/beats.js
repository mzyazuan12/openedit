// Beat markers on audio clips and cutting the main track on them.
// segment.beats holds µs from the clip's start on the timeline.

import { segmentEnd, mainTrack, findSegment } from "../project.js";
import { splitAt, updateSegment, MIN_DURATION } from "../ops.js";

// Beats found in the source file (µs) → the clip's own timeline offsets.
export function beatsForSegment(segment, sourceBeats) {
  const speed = segment.speed || 1;
  const span = segment.duration * speed;
  return sourceBeats
    .map((t) => (segment.reverse ? segment.sourceStart + span - t : t - segment.sourceStart))
    .filter((t) => t >= 0 && t <= span)
    .map((t) => Math.round(t / speed))
    .sort((a, b) => a - b);
}

export function addBeat(segment, local, minimum = 60_000) {
  const t = Math.round(local);
  if (t < 0 || t > segment.duration) return segment.beats || [];
  const beats = segment.beats || [];
  if (beats.some((b) => Math.abs(b - t) < minimum)) return beats;
  return [...beats, t].sort((a, b) => a - b);
}

export function removeBeatNear(segment, local, within = 100_000) {
  const beats = segment.beats || [];
  let best = -1;
  for (let i = 0; i < beats.length; i += 1) if (Math.abs(beats[i] - local) <= within && (best < 0 || Math.abs(beats[i] - local) < Math.abs(beats[best] - local))) best = i;
  return best < 0 ? beats : beats.filter((_, i) => i !== best);
}

export const timelineBeats = (segment) => (segment.beats || []).map((t) => segment.start + t);

// Splits main-track clips at the beats of an audio clip, keeping every
// `every`-th beat and leaving at least `minLength` between cuts.
export function cutOnBeats(project, segmentId, { every = 1, minLength = 300_000 } = {}) {
  const found = findSegment(project, segmentId);
  const main = mainTrack(project);
  if (!found || !main) return { project, cuts: 0 };
  let next = project;
  let cuts = 0;
  let last = -Infinity;
  const times = timelineBeats(found.segment).filter((_, i) => i % Math.max(1, every) === 0);
  for (const time of times) {
    if (time - last < minLength) continue;
    const target = mainTrack(next).segments.find((s) => time > s.start + Math.max(minLength, MIN_DURATION) && time < segmentEnd(s) - MIN_DURATION);
    if (!target) continue;
    next = splitAt(next, time, [target.id]);
    cuts += 1;
    last = time;
  }
  return { project: next, cuts };
}

export const setBeats = (project, segmentId, beats) => updateSegment(project, segmentId, { beats });
