import { useEffect, useState } from "react";
import { Icon } from "./Icon.jsx";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { setKey, removeKey, hasKeyAt, animatedValue } from "../../engine/keyframes.js";

// Value of `path` on a segment at the playhead (keyframes applied).
export function useLiveValue(segment, path) {
  const time = useEditor((s) => s.time);
  return animatedValue(segment, path, time - segment.start);
}

// Writes a value. If the property has keyframes, it sets/updates the key at
// the playhead instead of the static value.
export function writeValue(segmentId, path, value, mergeKey = path) {
  const s = useEditor.getState();
  const found = findSegment(s.project, segmentId);
  if (!found) return;
  const seg = found.segment;
  const local = s.time - seg.start;
  if (seg.keyframes?.[path]?.length) {
    s.update(segmentId, { keyframes: setKey(seg.keyframes, path, local, value) }, `kf:${mergeKey}`);
    return;
  }
  const parts = path.split(".");
  if (parts.length === 1) s.update(segmentId, { [path]: value }, mergeKey);
  else s.update(segmentId, { [parts[0]]: { [parts[1]]: value } }, mergeKey);
}

export function KeyframeButton({ segment, path }) {
  const time = useEditor((s) => s.time);
  const local = time - segment.start;
  const on = hasKeyAt(segment.keyframes, path, local);
  const has = Boolean(segment.keyframes?.[path]?.length);
  const toggle = () => {
    const s = useEditor.getState();
    const value = animatedValue(segment, path, local);
    const keyframes = on ? removeKey(segment.keyframes, path, local) : setKey(segment.keyframes, path, local, value);
    s.update(segment.id, { keyframes });
  };
  return (
    <button className={`kf ${on ? "on" : ""}`} title={on ? "Remove keyframe" : "Add keyframe"} onClick={toggle} style={{ opacity: has || on ? 1 : 0.6 }}>
      <Icon name="keyframe" size={11} fill={on} stroke={on ? 1.7 : 2} />
    </button>
  );
}

// A labelled slider + number box. `scale` converts the stored value to the
// shown value (e.g. 100 for opacity 0..1 shown as 0..100).
export function SliderRow({ label, value, min, max, step = 1, scale = 1, onChange, keyframe, suffix = "" }) {
  const shown = Math.round((value ?? 0) * scale * 100) / 100;
  const [text, setText] = useState(String(shown));
  useEffect(() => setText(String(shown)), [shown]);
  const commitText = () => {
    const n = Number(text);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)) / scale);
    else setText(String(shown));
  };
  return (
    <div className="row">
      <label title={label}>{label}</label>
      <input type="range" min={min} max={max} step={step} value={shown} onChange={(e) => onChange(Number(e.target.value) / scale)} onDoubleClick={() => onChange(0)} />
      <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <input className="num" value={text} onChange={(e) => setText(e.target.value)} onBlur={commitText} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        {suffix && <span style={{ color: "var(--text-3)", width: 10 }}>{suffix}</span>}
        {keyframe || <span style={{ width: 18 }} />}
      </span>
    </div>
  );
}

// Slider bound to a segment property, keyframe-aware.
export function PropSlider({ segment, path, label, min, max, step = 1, scale = 1, suffix = "", keyframes = true }) {
  const value = useLiveValue(segment, path);
  return (
    <SliderRow label={label} value={value} min={min} max={max} step={step} scale={scale} suffix={suffix}
      onChange={(v) => writeValue(segment.id, path, v)}
      keyframe={keyframes ? <KeyframeButton segment={segment} path={path} /> : null} />
  );
}

export function Toggle({ on, onChange }) {
  return <button className={`toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)} />;
}

export function Group({ title, right, children, toggle }) {
  return (
    <div className="group">
      <div className="group-h"><span>{title}</span>{right}{toggle}</div>
      {children}
    </div>
  );
}

export function ColorInput({ value, onChange }) {
  return (
    <span className="swatch" style={{ background: value || "#ffffff" }}>
      <input type="color" value={value || "#ffffff"} onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}

export function SelectRow({ label, value, options, onChange }) {
  return (
    <div className="row">
      <label>{label}</label>
      <select className="select-sm" style={{ width: "100%" }} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
      <span />
    </div>
  );
}
