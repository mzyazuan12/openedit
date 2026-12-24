// The keyframe panel under a clip (Alt+K): one row per animated property with
// draggable diamonds, previous / add-remove / next, and the easing menu.

import { useEditor } from "../store.js";
import * as ops from "../../engine/ops.js";
import { US } from "../../engine/project.js";
import { BASIC_EASES, EASE_PRESETS, propertyName, setKey, removeKey, hasKeyAt, animatedValue } from "../../engine/keyframes.js";
import { TIcon } from "./icons.jsx";
import { useTimelineUI } from "./ui.js";
import { LANE_ROW, animatedPaths, dragPointer } from "./geometry.js";
import { seek } from "./transport.js";

function keyEase(segment, paths, t) {
  for (const path of paths || animatedPaths(segment)) {
    const key = segment.keyframes?.[path]?.find((k) => Math.abs(k.t - t) <= 1000);
    if (key) return key.ease ?? "linear";
  }
  return "linear";
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// `paths` null means every property keyed at that time.
export function openKeyMenu(event, segmentId, paths, t) {
  event.preventDefault();
  event.stopPropagation();
  const state = useEditor.getState();
  const found = state.project.tracks.flatMap((track) => track.segments).find((s) => s.id === segmentId);
  if (!found) return;
  const current = keyEase(found, paths, t);
  const apply = (ease) => {
    const s = useEditor.getState();
    s.commit(ops.setKeyframeEase(s.project, segmentId, paths, t, ease), { label: "Keyframe easing" });
  };
  const item = (preset) => ({ label: preset.name, checked: same(current, preset.ease), onClick: () => apply(preset.ease) });
  useTimelineUI.getState().openMenu(event.clientX, event.clientY, [
    ...BASIC_EASES.map(item),
    { separator: true },
    { label: "Show all presets", submenu: EASE_PRESETS.map(item) },
    { label: "Custom curve…", onClick: () => useTimelineUI.getState().openDialog({ type: "curve", segmentId, paths, t, ease: current }) },
    { separator: true },
    {
      label: "Delete keyframe",
      onClick: () => {
        const s = useEditor.getState();
        s.commit(ops.removeKeyframes(s.project, segmentId, paths, t), { label: "Delete keyframe" });
      },
    },
  ]);
}

// Drag a diamond to retime it; a plain click moves the playhead there.
export function dragKeys(event, segment, paths, t, zoom) {
  if (event.button !== 0) return;
  event.stopPropagation();
  const base = useEditor.getState().project;
  const x0 = event.clientX;
  let moved = false;
  if (!useEditor.getState().selection.includes(segment.id)) useEditor.getState().select(segment.id);
  dragPointer(
    (e) => {
      if (!moved && Math.abs(e.clientX - x0) < 3) return;
      moved = true;
      let to = Math.round(t + ((e.clientX - x0) / zoom) * US);
      // Snap to the playhead.
      const playhead = useEditor.getState().time - segment.start;
      if (Math.abs(((to - playhead) / US) * zoom) < 6) to = playhead;
      useEditor.getState().commit(ops.moveKeyframes(base, segment.id, paths, t, to), { mergeKey: `key:${segment.id}:${t}`, label: "Move keyframe", base });
    },
    () => {
      if (!moved) seek(segment.start + t);
    },
  );
}

export function KeyframeLane({ segment, left, width, top, zoom }) {
  const time = useEditor((s) => s.time);
  const paths = animatedPaths(segment);
  const local = time - segment.start;
  const inside = local >= 0 && local <= segment.duration;

  const jump = (path, direction) => {
    const times = segment.keyframes[path].map((k) => k.t);
    const next = direction > 0 ? times.find((t) => t > local + 1000) : times.filter((t) => t < local - 1000).pop();
    if (next != null) seek(segment.start + next);
  };
  const toggle = (path) => {
    const on = hasKeyAt(segment.keyframes, path, local);
    const keyframes = on ? removeKey(segment.keyframes, path, local) : setKey(segment.keyframes, path, local, animatedValue(segment, path, local));
    useEditor.getState().update(segment.id, { keyframes });
  };

  return (
    <div className="tl-lane" style={{ left, width, top, height: Math.max(1, paths.length) * LANE_ROW }} onPointerDown={(e) => e.stopPropagation()}>
      {paths.length === 0 && <div className="tl-lane-row"><span className="tl-lane-label">No keyframes</span></div>}
      {paths.map((path) => (
        <div key={path} className="tl-lane-row">
          {segment.keyframes[path].map((key) => (
            <span key={key.t} className={`tl-lane-key ${inside && Math.abs(key.t - local) <= 1000 ? "on" : ""}`} style={{ left: (key.t / US) * zoom }}
              onPointerDown={(e) => dragKeys(e, segment, [path], key.t, zoom)} onContextMenu={(e) => openKeyMenu(e, segment.id, [path], key.t)}>
              <TIcon name="diamond" size={12} fill />
            </span>
          ))}
          <span className="tl-lane-label">
            {propertyName(path)}
            <button title="Previous keyframe" onClick={() => jump(path, -1)}><TIcon name="prev" size={12} /></button>
            <button title={hasKeyAt(segment.keyframes, path, local) ? "Delete keyframe" : "Add keyframe"} disabled={!inside} className={hasKeyAt(segment.keyframes, path, local) ? "on" : ""} onClick={() => toggle(path)}>
              <TIcon name="diamond" size={11} fill={hasKeyAt(segment.keyframes, path, local)} />
            </button>
            <button title="Next keyframe" onClick={() => jump(path, 1)}><TIcon name="next" size={12} /></button>
          </span>
        </div>
      ))}
    </div>
  );
}
