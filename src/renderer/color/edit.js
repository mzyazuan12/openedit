// Store bindings for model.js.

import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { animatedValue } from "../../engine/keyframes.js";
import { patchSegment, writeSegment, resetSegment, toggleKeys, neighbourKeys, getPath } from "./model.js";

export function segmentNow(segmentId) {
  const s = useEditor.getState();
  const found = findSegment(s.project, segmentId);
  if (!found) return null;
  const local = Math.min(found.segment.duration, Math.max(0, s.time - found.segment.start));
  return { ...found, local, state: s };
}

export function editSegment(segmentId, fn, { mergeKey = null, label = "Adjust" } = {}) {
  const now = segmentNow(segmentId);
  if (!now) return;
  const next = patchSegment(now.state.project, segmentId, (segment) => fn(segment, now.local));
  now.state.commit(next, { mergeKey: mergeKey && `clr:${segmentId}:${mergeKey}`, label });
}

export function write(segmentId, values, mergeKey = Object.keys(values).join()) {
  editSegment(segmentId, (segment, local) => writeSegment(segment, values, local), { mergeKey });
}

export function reset(segmentId, defaults) {
  editSegment(segmentId, (segment) => resetSegment(segment, defaults), { label: "Reset" });
}

export function toggleKeyframes(segmentId, paths, defaults) {
  editSegment(segmentId, (segment, local) => toggleKeys(segment, paths, local, defaults), { label: "Keyframe" });
}

export function jumpKeyframe(segmentId, paths, direction) {
  const now = segmentNow(segmentId);
  if (!now) return;
  const t = neighbourKeys(now.segment, paths, now.local)[direction];
  if (t != null) useEditor.setState({ time: now.segment.start + t });
}

// The value of `path` at the playhead.
export function useValue(segment, path, fallback = 0) {
  const time = useEditor((s) => s.time);
  const local = Math.min(segment.duration, Math.max(0, time - segment.start));
  return animatedValue(segment, path, local) ?? getPath(segment, path) ?? fallback;
}
