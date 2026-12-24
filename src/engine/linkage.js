// Linkage: items that sit over a main-track clip (text, stickers, effects,
// filters, adjustment layers, sound effects and voiceovers) follow that clip
// when an edit moves it, and go with it when it is deleted. Default linked
// kinds match the reference editor: text, effect, sticker, filter, adjust,
// sound effects and text to speech; "audio" (other sound) and "overlay" can
// be turned on in the linkage settings (project.linkKinds).

import { segmentEnd } from "./project.js";

export const DEFAULT_LINKED = ["text", "effect", "sticker", "filter", "adjust", "sound", "tts"];

export const LINK_KINDS = [
  ["adjust", "Adjust"],
  ["effect", "Effects"],
  ["filter", "Filters"],
  ["audio", "Audio"],
  ["sound", "Sound effects"],
  ["sticker", "Stickers"],
  ["text", "Text"],
  ["tts", "Text to speech"],
  ["overlay", "Overlay"],
];

function linkKind(material, track) {
  if (!material) return null;
  if (material.kind === "audio") return material.tts ? "tts" : material.sfx ? "sound" : "audio";
  if (track.kind === "video") return "overlay";
  return material.kind === "text" ? "text" : track.kind;
}

// Shifts linked items in `after` by how far the main-track clip they started
// over moved between `before` and `after`, and removes the ones whose clip was
// deleted. Returns `after` (new object if changed).
export function applyLinkage(before, after, kinds = after.linkKinds || DEFAULT_LINKED) {
  const oldMain = before.tracks.find((t) => t.main);
  const newMain = after.tracks.find((t) => t.main);
  if (!oldMain || !newMain) return after;
  const moved = new Map();
  for (const seg of oldMain.segments) {
    const now = newMain.segments.find((s) => s.id === seg.id);
    if (now && now.start !== seg.start) moved.set(seg.id, { from: seg.start, to: seg.start === now.start ? 0 : now.start - seg.start, end: segmentEnd(seg) });
  }
  // A pure deletion: clips left the main track and nothing new arrived on it.
  const removed = new Set();
  const known = new Set(oldMain.segments.map((s) => s.id));
  if (newMain.segments.every((s) => known.has(s.id))) {
    const alive = new Set(after.tracks.flatMap((t) => t.segments.map((s) => s.id)));
    for (const seg of oldMain.segments) if (!alive.has(seg.id)) removed.add(seg.id);
  }
  if (!moved.size && !removed.size) return after;
  const owner = (time) => oldMain.segments.find((seg) => time >= seg.start && time < segmentEnd(seg));
  const earlier = new Map(before.tracks.flatMap((t) => t.segments).map((s) => [s.id, s]));
  let changed = false;
  const tracks = after.tracks.map((track) => {
    if (track.main || track.locked) return track;
    let trackChanged = false;
    const segments = [];
    for (const seg of track.segments) {
      const was = earlier.get(seg.id);
      const kind = was && was.start === seg.start ? linkKind(after.materials[seg.materialId], track) : null; // not edited directly
      const host = kind && kinds.includes(kind) ? owner(seg.start) : null;
      if (host && removed.has(host.id)) {
        trackChanged = true;
        continue;
      }
      const shift = host && moved.get(host.id);
      if (!shift) {
        segments.push(seg);
        continue;
      }
      trackChanged = true;
      segments.push({ ...seg, start: Math.max(0, seg.start + shift.to) });
    }
    if (!trackChanged) return track;
    changed = true;
    return { ...track, segments: segments.sort((a, b) => a.start - b.start) };
  });
  if (!changed) return after;
  return { ...after, tracks: tracks.filter((track) => track.main || track.segments.length) };
}
