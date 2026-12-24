// The Adjust tab: Basic, HSL, Curves, Color wheel and Mask, with the bottom
// bar. Used for video/image clips and for adjustment layers.

import { useState } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { Segmented } from "./ui.jsx";
import { AdjustBasic } from "./AdjustBasic.jsx";
import { AdjustHSL } from "./AdjustHSL.jsx";
import { AdjustCurves } from "./AdjustCurves.jsx";
import { AdjustWheels } from "./AdjustWheels.jsx";
import { MaskPanel } from "./MaskPanel.jsx";
import { PresetDialog } from "./PresetDialog.jsx";
import { ADJUST_PRESETS } from "./presets.js";
import { isAdjustSegment, isVisualSegment, setAdjustEverywhere, portableAdjust } from "./model.js";
import { segmentNow } from "./edit.js";
import "./color.css";

const TABS = [["basic", "Basic"], ["hsl", "HSL"], ["curves", "Curves"], ["wheels", "Color wheel"], ["mask", "Mask"]];
let lastTab = "basic";

export function AdjustPanel({ segment }) {
  const [tab, setTab] = useState(lastTab);
  const [saving, setSaving] = useState(false);
  const project = useEditor((s) => s.project);
  const current = findSegment(project, segment.id)?.segment;
  if (!current) return null;
  const material = project.materials[current.materialId];
  const choose = (id) => {
    lastTab = id;
    setTab(id);
  };
  const portable = () => {
    const now = segmentNow(current.id);
    return portableAdjust(now.segment, now.local);
  };
  const applyAll = () => {
    const state = useEditor.getState();
    const layer = isAdjustSegment(state.project, current);
    const match = (p, track, s) => s.id !== current.id && (layer ? isAdjustSegment(p, s) : isVisualSegment(p, track, s));
    const next = setAdjustEverywhere(state.project, portable(), match);
    if (next === state.project) return state.showToast("There are no other clips to apply this to.");
    state.commit(next, { label: "Apply to all" });
    return state.showToast("Applied to all clips.");
  };
  const Body = { basic: AdjustBasic, hsl: AdjustHSL, curves: AdjustCurves, wheels: AdjustWheels }[tab];
  return (
    <div className="clr-panel">
      <Segmented tabs={TABS} value={tab} onChange={choose} />
      {Body ? (
        <Body key={current.id} segment={current} />
      ) : (
        <div className="clr-content" style={{ paddingTop: 8 }}>
          <MaskPanel key={current.id} segment={current} material={material} target="adjust" />
        </div>
      )}
      {tab !== "mask" && (
        <div className="clr-bottom">
          <button type="button" className="clr-btn primary" onClick={() => setSaving(true)}>Save as preset</button>
          <button type="button" className="clr-btn" onClick={applyAll}>Apply to all</button>
        </div>
      )}
      {saving && <PresetDialog storageKey={ADJUST_PRESETS} values={portable} onClose={() => setSaving(false)} />}
    </div>
  );
}
