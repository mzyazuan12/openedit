// Controls of the colour panels, sized like the reference editor.

import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { Icon } from "./icons.jsx";
import { hasKeys, neighbourKeys } from "./model.js";
import { toggleKeyframes, jumpKeyframe } from "./edit.js";
import "./color.css";

export function Checkbox({ on, onChange, title }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} title={title} className={`clr-check ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      {on && <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 5.2l2 2L8 3" fill="none" stroke="#fff" strokeWidth="1.6" /></svg>}
    </button>
  );
}

export function IconButton({ icon, title, onClick, on, disabled }) {
  return (
    <button type="button" className={`clr-icon ${on ? "on" : ""}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}>
      <Icon name={icon} />
    </button>
  );
}

export function Keyframes({ segment, paths, defaults }) {
  const time = useEditor((s) => s.time);
  const local = time - segment.start;
  const inside = local >= 0 && local <= segment.duration;
  const on = hasKeys(segment, paths, local);
  const { prev, next } = neighbourKeys(segment, paths, local);
  return (
    <span className="clr-kf">
      <button type="button" className="clr-kf-arrow" title="Last keyframe" disabled={prev == null} onClick={() => jumpKeyframe(segment.id, paths, "prev")}>
        <svg width="6" height="10" viewBox="0 0 6 10"><path d="M5 1L1 5l4 4" fill="none" stroke="currentColor" /></svg>
      </button>
      <button type="button" className={`clr-kf-key ${on ? "on" : ""}`} title={on ? "Delete keyframe" : "Add keyframe"} disabled={!inside} onClick={() => toggleKeyframes(segment.id, paths, defaults)}>
        <svg width="12" height="16" viewBox="0 0 12 16"><path d="M6 3l5 5-5 5-5-5z" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.2" /></svg>
      </button>
      <button type="button" className="clr-kf-arrow" title="Next keyframe" disabled={next == null} onClick={() => jumpKeyframe(segment.id, paths, "next")}>
        <svg width="6" height="10" viewBox="0 0 6 10"><path d="M1 1l4 4-4 4" fill="none" stroke="currentColor" /></svg>
      </button>
    </span>
  );
}

// A group with its 22px header. `checked`/`onCheck` add the enable box.
export function Group({ title, checked, onCheck, collapsible = true, defaultOpen = true, keyframes, onReset, right, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const shown = !collapsible || open;
  return (
    <section className="clr-group">
      <header className="clr-group-h">
        {onCheck && <Checkbox on={checked} title={title} onChange={(v) => { onCheck(v); if (v) setOpen(true); }} />}
        <button type="button" className="clr-group-title" onClick={() => collapsible && setOpen(!open)}>
          {title}
          {collapsible && <span className={`clr-chevron ${shown ? "" : "closed"}`}><Icon name="chevron" /></span>}
        </button>
        <span className="clr-grow" />
        {keyframes && <Keyframes {...keyframes} />}
        {right}
        {onReset && <IconButton icon="reset" title="Reset" onClick={onReset} />}
      </header>
      {shown && children && <div className="clr-group-b">{children}</div>}
    </section>
  );
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const roundTo = (v, step) => {
  const decimals = (String(step).split(".")[1] || "").length;
  return Number((Math.round(v / step) * step).toFixed(decimals));
};

// Number field with its stepper: Up/Down and the wheel step, Shift ×10.
export function ValueBox({ value, min, max, step = 1, onChange, stepper = true, width = 72, title }) {
  const decimals = (String(step).split(".")[1] || "").length;
  const shown = Number(value || 0).toFixed(decimals);
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  const ref = useRef(null);
  useEffect(() => { if (!editing) setText(shown); }, [shown, editing]);
  const latest = useRef(value);
  latest.current = value;
  const bump = (direction, big) => onChange(clamp(roundTo(Number(latest.current || 0) + direction * step * (big ? 10 : 1), step), min, max));
  const commit = () => {
    setEditing(false);
    const n = Number(text);
    if (text.trim() !== "" && Number.isFinite(n) && n !== Number(shown)) onChange(clamp(roundTo(n, step), min, max));
    else setText(shown);
  };
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const wheel = (e) => {
      if (document.activeElement !== node) return;
      e.preventDefault();
      setEditing(false);
      bump(e.deltaY < 0 ? 1 : -1, e.shiftKey);
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  });
  return (
    <span className="clr-value" style={{ width }} title={title}>
      <input
        ref={ref}
        value={text}
        onFocus={(e) => { setEditing(true); e.target.select(); }}
        onChange={(e) => { setEditing(true); setText(e.target.value); }}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { setText(shown); setEditing(false); }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setEditing(false);
            bump(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
          }
        }}
      />
      {stepper && (
        <span className="clr-stepper">
          <button type="button" tabIndex={-1} aria-label="Increase" onClick={(e) => bump(1, e.shiftKey)}><svg width="8" height="5"><path d="M1 4l3-3 3 3" fill="none" stroke="currentColor" /></svg></button>
          <button type="button" tabIndex={-1} aria-label="Decrease" onClick={(e) => bump(-1, e.shiftKey)}><svg width="8" height="5"><path d="M1 1l3 3 3-3" fill="none" stroke="currentColor" /></svg></button>
        </span>
      )}
    </span>
  );
}

// 2px track with an 8x12 handle; a centre-zero range fills from the middle.
export function Track({ value, min, max, step = 1, onChange, gradient, label }) {
  const ref = useRef(null);
  const centred = min < 0;
  const at = clamp(((value || 0) - min) / (max - min), 0, 1);
  const zero = centred ? -min / (max - min) : 0;
  const pick = (event) => {
    const box = ref.current.getBoundingClientRect();
    let v = min + clamp((event.clientX - box.left - 4) / Math.max(1, box.width - 8), 0, 1) * (max - min);
    if (centred && Math.abs(v) <= (max - min) * 0.015) v = 0;
    onChange(clamp(roundTo(v, step), min, max));
  };
  return (
    <div
      ref={ref}
      className="clr-track"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); pick(e); }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && pick(e)}
      onKeyDown={(e) => {
        const direction = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
        if (!direction) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(clamp(roundTo((value || 0) + direction * step * (e.shiftKey ? 10 : 1), step), min, max));
      }}
    >
      <div className="clr-rail" style={gradient ? { background: `linear-gradient(to right, ${gradient.join(", ")})` } : null}>
        {!gradient && <div className="clr-fill" style={{ left: `${Math.min(at, zero) * 100}%`, width: `${Math.abs(at - zero) * 100}%` }} />}
      </div>
      {centred && !gradient && <div className="clr-tick" style={{ left: `calc(4px + (100% - 8px) * ${zero})` }} />}
      <div className="clr-handle" style={{ left: `calc((100% - 8px) * ${at})` }} />
    </div>
  );
}

// Label line, then track + value box (+ keyframe control).
export function Slider({ label, value, min = 0, max = 100, step = 1, def = 0, onChange, gradient, keyframes }) {
  return (
    <div className="clr-slider">
      <label onDoubleClick={() => onChange(def)}>{label}</label>
      <div className="clr-slider-line">
        <Track value={value} min={min} max={max} step={step} gradient={gradient} onChange={onChange} label={label} />
        <ValueBox value={value} min={min} max={max} step={step} onChange={onChange} />
        {keyframes && <Keyframes {...keyframes} />}
      </div>
    </div>
  );
}

export function Row({ label, children, keyframes }) {
  return (
    <div className="clr-row">
      <label>{label}</label>
      <div className="clr-row-v">{children}</div>
      {keyframes && <Keyframes {...keyframes} />}
    </div>
  );
}

export function Combo({ value, options, onChange, label }) {
  return (
    <select className="clr-combo" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}
    </select>
  );
}

export function Switch({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`clr-switch ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function Segmented({ tabs, value, onChange }) {
  return (
    <div className="clr-seg-block">
      <div className="clr-seg" role="tablist">
        {tabs.map(([id, label]) => (
          <button type="button" key={id} role="tab" aria-selected={value === id} className={value === id ? "on" : ""} onClick={() => onChange(id)}>{label}</button>
        ))}
      </div>
    </div>
  );
}
