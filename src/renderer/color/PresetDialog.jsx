// "Save as preset" dialog and the preset tiles.

import { useEffect, useState } from "react";
import { addPreset, listPresets, onPresets, removePreset, ADJUST_PRESETS } from "./presets.js";
import { IconButton } from "./ui.jsx";
import { useEditor } from "../store.js";
import { DEFAULT_ADJUST } from "../../engine/project.js";
import "./color.css";

export function PresetDialog({ storageKey, values, onClose }) {
  const [name, setName] = useState("My presets");
  const [taken, setTaken] = useState(false);
  const submit = () => {
    if (!name.trim()) return;
    if (!addPreset(storageKey, name.trim(), values())) return setTaken(true);
    return onClose();
  };
  return (
    <div className="clr-dialog-bg" onClick={onClose}>
      <div className="clr-dialog" role="dialog" aria-label="Save as preset" onClick={(e) => e.stopPropagation()}>
        <b>Save as preset</b>
        <input autoFocus value={name} onChange={(e) => { setName(e.target.value); setTaken(false); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") submit(); if (e.key === "Escape") onClose(); }} />
        {taken && <span className="err">This preset name already exists</span>}
        <div className="acts">
          <button type="button" className="clr-btn primary" onClick={submit}>Save</button>
          <button type="button" className="clr-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export function usePresets(key) {
  const [list, setList] = useState(() => listPresets(key));
  useEffect(() => onPresets(() => setList(listPresets(key))), [key]);
  return list;
}

export function PresetTiles({ storageKey, onApply }) {
  const list = usePresets(storageKey);
  if (!list.length) return <span className="clr-note">No presets yet.</span>;
  return (
    <div className="clr-presets">
      {list.map((preset) => (
        <div key={preset.id} className="clr-preset" role="button" tabIndex={0} onClick={() => onApply(preset.values)} onKeyDown={(e) => e.key === "Enter" && onApply(preset.values)}>
          {preset.name}
          <span onClick={(e) => e.stopPropagation()}><IconButton icon="trash" title="Delete preset" onClick={() => removePreset(storageKey, preset.id)} /></span>
        </div>
      ))}
    </div>
  );
}

// Material panel > Adjustment > My presets: each preset is added to the
// timeline as an adjustment layer.
export function AdjustPresets() {
  const apply = (adjust) => {
    const state = useEditor.getState();
    const id = state.addGenerated("adjust", { name: "Adjustment" }, { overlay: true });
    useEditor.getState().update(id, { adjust: { ...DEFAULT_ADJUST, ...adjust } });
  };
  return <PresetTiles storageKey={ADJUST_PRESETS} onApply={apply} />;
}
