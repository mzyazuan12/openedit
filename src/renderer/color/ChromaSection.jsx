// Cutout > Chroma key.

import { useEffect } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { Group, Row, Slider, IconButton } from "./ui.jsx";
import { write, editSegment, useValue } from "./edit.js";
import { useOverlay, startEyedropper, stopEyedropper } from "./overlayStore.js";

const DEFAULT_CHROMA = { color: "#00b140", intensity: 0, shadow: 0, feather: 0, spill: 0, softness: 20 };
const SLIDERS = [["intensity", "Intensity"], ["shadow", "Shadow"], ["feather", "Feather edge"], ["spill", "Clean up edge"]];
const PATHS = SLIDERS.map(([key]) => `chroma.${key}`);

const setChroma = (segmentId, chroma) =>
  editSegment(segmentId, (s) => ({ ...s, chroma, keyframes: Object.fromEntries(Object.entries(s.keyframes || {}).filter(([path]) => !path.startsWith("chroma."))) }), { label: "Chroma key" });

export function ChromaSection({ segment }) {
  const current = useEditor((s) => findSegment(s.project, segment.id)?.segment);
  const picking = useOverlay((s) => Boolean(s.eyedropper));
  useEffect(() => () => stopEyedropper(), [segment.id]);
  if (!current) return null;
  const chroma = current.chroma;
  const on = Boolean(chroma);
  const pick = () => {
    if (picking) return stopEyedropper();
    return startEyedropper(current.id, (color) => {
      // A first pick gets a working strength so the result is visible.
      if (!chroma) setChroma(current.id, { ...DEFAULT_CHROMA, color, intensity: 30 });
      else write(current.id, { "chroma.color": color, ...(chroma.intensity ? {} : { "chroma.intensity": 30 }) }, "chroma-pick");
    });
  };
  return (
    <Group key={on ? "on" : "off"} title="Chroma key" checked={on} defaultOpen={on} onCheck={(v) => setChroma(current.id, v ? { ...DEFAULT_CHROMA } : null)} onReset={() => setChroma(current.id, on ? { ...DEFAULT_CHROMA } : null)} keyframes={on ? { segment: current, paths: PATHS } : null}>
      <Row label="Color picker">
        <IconButton icon="eyedropper" title="Color picker" on={picking} onClick={pick} />
        <label className="clr-color" style={{ width: 22, height: 22, background: chroma?.color || "#00b140" }}>
          <input type="color" aria-label="Key colour" value={chroma?.color || "#00b140"} onChange={(e) => (on ? write(current.id, { "chroma.color": e.target.value }) : setChroma(current.id, { ...DEFAULT_CHROMA, color: e.target.value }))} />
        </label>
      </Row>
      <span className="clr-note">Pick the color then adjust its intensity.</span>
      {SLIDERS.map(([key, label]) => <ChromaSlider key={key} segment={current} name={key} label={label} enable={(v) => setChroma(current.id, { ...DEFAULT_CHROMA, [key]: v })} />)}
    </Group>
  );
}

function ChromaSlider({ segment, name, label, enable }) {
  const value = useValue(segment, `chroma.${name}`);
  return <Slider label={label} value={value} onChange={(v) => (segment.chroma ? write(segment.id, { [`chroma.${name}`]: v }) : enable(v))} keyframes={{ segment, paths: [`chroma.${name}`] }} />;
}
