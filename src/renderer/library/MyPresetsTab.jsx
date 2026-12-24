// Material panel › Media › My presets: looks saved from a clip, to reuse on
// others. Presets saved in the Adjust, Retouch and Text panels are listed too.

import { useState } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { PRESET_KINDS, applyPreset, capturePreset } from "../../engine/library/presets.js";
import { usePresets } from "../color/PresetDialog.jsx";
import { ADJUST_PRESETS, RETOUCH_PRESETS, removePreset } from "../color/presets.js";
import { deletePreset, useUserPresets } from "../text/userPresets.js";
import { addMyPreset, removeMyPreset, renameMyPreset, useMyPresets } from "./presetStore.js";
import { MotionPresets } from "./MotionPresets.jsx";
import { Button, Renamable, Section } from "./ui.jsx";

const state = () => useEditor.getState();

function apply(preset) {
  const s = state();
  const { project, count } = applyPreset(s.project, s.selection, preset);
  if (!count) return s.showToast("Select a clip this preset can be used on.");
  s.commit(project, { label: "Apply preset" });
  return s.showToast(`Applied "${preset.name}".`);
}

function applyAdjust(values) {
  const s = state();
  if (applyPreset(s.project, s.selection, { kind: "adjust", values: { adjust: values } }).count) return apply({ kind: "adjust", name: "Adjustment", values: { adjust: values } });
  // Nothing suitable selected: add it as an adjustment layer.
  const id = s.addGenerated("adjust", { name: "Adjustment" }, { overlay: true });
  return state().update(id, { adjust: structuredClone(values) });
}

function applyRetouch(values) {
  const s = state();
  let next = s.project;
  for (const id of s.selection) {
    const found = findSegment(next, id);
    const kind = found && next.materials[found.segment.materialId]?.kind;
    if (!found || found.track.locked || (kind !== "video" && kind !== "image")) continue;
    next = ops.updateSegment(next, id, { retouch: { ...found.segment.retouch, ...values, off: false } });
  }
  if (next === s.project) return s.showToast("Select a video or photo first.");
  return s.commit(next, { label: "Apply preset" });
}

function applyText(preset) {
  const s = state();
  const result = applyPreset(s.project, s.selection, { kind: "text", values: { style: preset.style } });
  if (result.count) return s.commit(result.project, { label: "Apply preset" });
  return s.addGenerated("text", { name: preset.name, text: preset.text, style: structuredClone(preset.style) });
}

function Item({ name, onApply, onDelete, onRename }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="lib-item">
      <Renamable value={name} editing={editing} onDone={() => setEditing(false)} onRename={onRename} />
      <button type="button" onClick={onApply}>Apply</button>
      {onRename ? <button type="button" onClick={() => setEditing(true)}>Rename</button> : <span />}
      <button type="button" onClick={onDelete}>Delete</button>
    </div>
  );
}

function Save() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const count = useMyPresets().length;
  const [kindId, setKind] = useState(null);
  const [name, setName] = useState("");
  const id = selection.length === 1 ? selection[0] : null;
  const kinds = id ? PRESET_KINDS.filter((k) => capturePreset(project, id, k.id)) : [];
  if (!id) return <div className="lib-note">Select one clip to save its look as a preset.</div>;
  if (!kinds.length) return <div className="lib-note">This clip has nothing to save yet.</div>;
  const kind = kinds.find((k) => k.id === kindId) || kinds[0];
  const save = () => {
    try {
      addMyPreset(kind.id, name.trim() || `${kind.name} ${count + 1}`, capturePreset(project, id, kind.id));
      setName("");
    } catch (error) {
      state().showToast(error.message);
    }
  };
  return (
    <>
      <div className="lib-chips">
        {kinds.map((k) => <button type="button" key={k.id} className={`lib-chip ${k.id === kind.id ? "on" : ""}`} onClick={() => setKind(k.id)}>{k.name}</button>)}
      </div>
      <div className="lib-row" style={{ marginTop: 8 }}>
        <input className="lib-input" style={{ flex: 1 }} placeholder="Preset name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") save(); }} />
        <Button primary onClick={save}>Save as preset</Button>
      </div>
    </>
  );
}

export function MyPresetsTab() {
  const mine = useMyPresets();
  const adjust = usePresets(ADJUST_PRESETS);
  const retouch = usePresets(RETOUCH_PRESETS);
  const text = useUserPresets();
  const nothing = !mine.length && !adjust.length && !retouch.length && !text.length;
  return (
    <div className="lib-root">
      <Section title="Save from the selected clip"><Save /></Section>
      {PRESET_KINDS.map((kind) => {
        const list = mine.filter((p) => p.kind === kind.id);
        if (!list.length) return null;
        return (
          <Section key={kind.id} title={kind.name}>
            <div className="lib-list">
              {list.map((p) => <Item key={p.id} name={p.name} onApply={() => apply(p)} onRename={(n) => renameMyPreset(p.id, n)} onDelete={() => removeMyPreset(p.id)} />)}
            </div>
          </Section>
        );
      })}
      {[["Adjust panel presets", adjust, ADJUST_PRESETS, applyAdjust], ["Retouch panel presets", retouch, RETOUCH_PRESETS, applyRetouch]].map(([title, list, key, run]) => list.length > 0 && (
        <Section key={key} title={title}>
          <div className="lib-list">{list.map((p) => <Item key={p.id} name={p.name} onApply={() => run(p.values)} onDelete={() => removePreset(key, p.id)} />)}</div>
        </Section>
      ))}
      {text.length > 0 && (
        <Section title="Text panel presets">
          <div className="lib-list">{text.map((p) => <Item key={p.id} name={p.name} onApply={() => applyText(p)} onDelete={() => deletePreset(p.id)} />)}</div>
        </Section>
      )}
      {nothing && <div className="lib-empty">Saved presets appear here.</div>}
      <Section title="Movement presets"><MotionPresets /></Section>
    </div>
  );
}
