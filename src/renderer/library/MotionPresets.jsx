// Keyframe animation presets for the selected clips.

import { useEditor } from "../store.js";
import { MOTION_PRESETS, applyMotion, canAnimate } from "../../engine/library/motion.js";
import { Button } from "./ui.jsx";
import "./library.css";

export function MotionPresets() {
  const selection = useEditor((s) => s.selection);
  const project = useEditor((s) => s.project);
  const targets = selection.filter((id) => canAnimate(project, id));
  const apply = (presetId, name) => {
    const state = useEditor.getState();
    const next = applyMotion(state.project, targets, presetId);
    if (next === state.project) return state.showToast("Select an unlocked clip first.");
    return state.commit(next, { label: name });
  };
  if (!targets.length) return <div className="lib-note">Select a clip to add camera movement with keyframes.</div>;
  return (
    <div className="lib-root">
      <div className="lib-chips">
        {MOTION_PRESETS.map((p) => <button type="button" key={p.id} className="lib-chip" onClick={() => apply(p.id, p.name)}>{p.name}</button>)}
      </div>
      <div><Button onClick={() => apply(null, "Remove movement")}>Remove movement</Button></div>
      <div className="lib-note">This replaces the clip's position, scale and rotation keyframes. They can be edited on the timeline.</div>
    </div>
  );
}
