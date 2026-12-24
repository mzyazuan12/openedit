// Linkage: items that sit over a main-track clip (text, stickers, effects,
// filters, adjustment layers, sound effects and voiceovers) follow that clip
// when an edit moves it. Default linked kinds match the reference editor:
// text, effect, sticker, filter, adjust, sound effects and text to speech.

import { segmentEnd } from "./project.js";

export const DEFAULT_LINKED = ["text", "effect", "sticker", "filter", "adjust", "sound", "tts"];

function linkKind(material, track) {
  if (!material) return null;
  if (material.kind === "audio") return material.tts ? "tts" : material.sfx ? "sound" : null;
  if (track.kind === "video") return null; // overlays are not linked by default
  return material.kind === "text" ? "text" : track.kind;
}

// Shifts linked items in `after` by how far the main-track clip they started
// over moved between `before` and `after`. Returns `after` (new object if changed).
export function applyLinkage(before, after, kinds = DEFAULT_LINKED) {
  const oldMain = before.tracks.find((t) => t.main);
  const newMain = after.tracks.find((t) => t.main);
  if (!oldMain || !newMain) return after;
  const moved = new Map();
  for (const seg of oldMain.segments) {
    const now = newMain.segments.find((s) => s.id === seg.id);
    if (now && now.start !== seg.start) moved.set(seg.id, { from: seg.start, to: seg.start === now.start ? 0 : now.start - seg.start, end: segmentEnd(seg) });
  }
  if (!moved.size) return after;
  const owner = (time) => oldMain.segments.find((seg) => time >= seg.start && time < segmentEnd(seg));
  let changed = false;
  const tracks = after.tracks.map((track) => {
    if (track.main || track.locked) return track;
    let trackChanged = false;
    const segments = track.segments.map((seg) => {
      const was = before.tracks.flatMap((t) => t.segments).find((s) => s.id === seg.id);
      if (!was || was.start !== seg.start) return seg; // edited directly in this change
      const kind = linkKind(after.materials[seg.materialId], track);
      if (!kind || !kinds.includes(kind)) return seg;
      const host = owner(seg.start);
      const shift = host && moved.get(host.id);
      if (!shift) return seg;
      trackChanged = true;
      return { ...seg, start: Math.max(0, seg.start + shift.to) };
    });
    if (!trackChanged) return track;
    changed = true;
    return { ...track, segments: segments.sort((a, b) => a.start - b.start) };
  });
  if (!changed) return after;
  return { ...after, tracks };
}
