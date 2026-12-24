// Previous / diamond / next keyframe control.

import { useEditor } from "../store.js";
import { hasKeyAt } from "../../engine/keyframes.js";
import { TextIcon } from "./icons.jsx";
import { seekTo, toggleKeyframes } from "./actions.js";

export function Keyframes({ segment, paths }) {
  const time = useEditor((s) => s.time);
  const local = time - segment.start;
  const times = [...new Set(paths.flatMap((p) => (segment.keyframes?.[p] || []).map((k) => k.t)))].sort((a, b) => a - b);
  const on = paths.some((p) => hasKeyAt(segment.keyframes, p, local));
  const previous = [...times].reverse().find((t) => t < local - 1000);
  const next = times.find((t) => t > local + 1000);
  const inside = local >= 0 && local <= segment.duration;
  return (
    <span className={`txt-kf ${times.length ? "has" : ""}`}>
      <button type="button" className="nav" title="Previous keyframe" disabled={previous == null} onClick={() => seekTo(segment.start + previous)}><TextIcon name="left" size={8} /></button>
      <button type="button" className={`dia ${on ? "on" : ""}`} title={on ? "Delete keyframe" : "Add keyframe"} disabled={!inside} onClick={() => toggleKeyframes(segment.id, paths, on)}><i /></button>
      <button type="button" className="nav" title="Next keyframe" disabled={next == null} onClick={() => seekTo(segment.start + next)}><TextIcon name="right" size={8} /></button>
    </span>
  );
}
