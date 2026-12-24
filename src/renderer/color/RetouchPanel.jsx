// Video > Retouch: skin smoothing, brightening, detail and skin tone.

import { useState } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { Group, Row, Slider, Switch } from "./ui.jsx";
import { write, reset, useValue, segmentNow } from "./edit.js";
import { PresetDialog, PresetTiles } from "./PresetDialog.jsx";
import { RETOUCH_PRESETS } from "./presets.js";
import "./color.css";

const SKIN = [["smooth", "Smooth"], ["whiten", "Brighten"], ["sharpen", "Sharpen"]];

export function RetouchPanel({ segment }) {
  const current = useEditor((s) => findSegment(s.project, segment.id)?.segment);
  const [saving, setSaving] = useState(false);
  if (!current) return null;
  const retouch = current.retouch || {};
  const on = !retouch.off;
  const portable = () => {
    const { segment: s } = segmentNow(current.id);
    const r = s.retouch || {};
    return { smooth: r.smooth || 0, whiten: r.whiten || 0, sharpen: r.sharpen || 0, tone: r.tone || 0, skinOnly: r.skinOnly !== false };
  };
  return (
    <div className="clr-panel">
      <div className="clr-content">
        <Group title="Skin" checked={on} onCheck={(v) => write(current.id, { "retouch.off": !v })} keyframes={{ segment: current, paths: SKIN.map(([k]) => `retouch.${k}`) }} onReset={() => reset(current.id, Object.fromEntries(SKIN.map(([k]) => [`retouch.${k}`, 0])))}>
          <div className="clr-block">{SKIN.map(([key, label]) => <RetouchSlider key={key} segment={current} name={key} label={label} />)}</div>
          <Row label="Skin areas only">
            <span className="clr-grow" />
            <Switch label="Skin areas only" on={retouch.skinOnly !== false} onChange={(v) => write(current.id, { "retouch.skinOnly": v })} />
          </Row>
          <span className="clr-note">Skin is found by its colour. Turn this off to retouch the whole picture.</span>
        </Group>
        <Group title="Skin tone" keyframes={{ segment: current, paths: ["retouch.tone"] }} onReset={() => reset(current.id, { "retouch.tone": 0 })}>
          <RetouchSlider segment={current} name="tone" label="Cool to warm" min={-50} max={50} />
        </Group>
        <Group title="My presets" defaultOpen={false}>
          <PresetTiles storageKey={RETOUCH_PRESETS} onApply={(values) => write(current.id, Object.fromEntries(Object.entries({ ...values, off: false }).map(([k, v]) => [`retouch.${k}`, v])), "retouch-preset")} />
        </Group>
      </div>
      <div className="clr-bottom">
        <button type="button" className="clr-btn" onClick={() => setSaving(true)}>Save as preset</button>
      </div>
      {saving && <PresetDialog storageKey={RETOUCH_PRESETS} values={portable} onClose={() => setSaving(false)} />}
    </div>
  );
}

function RetouchSlider({ segment, name, label, min = 0, max = 100 }) {
  const value = useValue(segment, `retouch.${name}`);
  return <Slider label={label} min={min} max={max} value={value} onChange={(v) => write(segment.id, { [`retouch.${name}`]: v })} keyframes={{ segment, paths: [`retouch.${name}`] }} />;
}
