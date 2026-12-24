// Inspector controls shared by the audio and video-tool panels.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor } from "../store.js";
import { Icon } from "../components/Icon.jsx";
import { setKey, hasKeyAt, animatedValue } from "../../engine/keyframes.js";
import "./controls.css";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function Check({ on, onChange, disabled, title }) {
  return (
    <button type="button" className={`au-check ${on ? "on" : ""}`} disabled={disabled} title={title || (on ? "Turn off" : "Turn on")}
      aria-pressed={on} onClick={(e) => { e.stopPropagation(); onChange?.(!on); }} />
  );
}

export function CheckRow({ on, onChange, label, disabled }) {
  return (
    <label className="au-checkrow" style={disabled ? { opacity: 0.3 } : null} onClick={() => !disabled && onChange(!on)}>
      <span className={`au-check ${on ? "on" : ""}`} />
      {label}
    </label>
  );
}

export function Help({ text }) {
  return <span className="au-help" title={text}>?</span>;
}

// A collapsible inspector group with the header controls in CapCut's order.
export function Section({ title, checked, onCheck, checkDisabled, help, summary, error, onReset, resetDisabled, keyframe, defaultOpen = false, collapsible = true, wide = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const body = children && (!collapsible || open);
  const turn = (on) => {
    onCheck?.(on);
    if (on && children) setOpen(true);
  };
  return (
    <section className="au-section">
      <div className="au-head">
        <div className="au-head-main">
          {onCheck && <Check on={checked} onChange={turn} disabled={checkDisabled} />}
          <span className="au-title" title={collapsible && children ? (open ? "Hide" : "Expand") : undefined} onClick={() => collapsible && setOpen(!open)}>
            {title}
          </span>
          {help && <Help text={help} />}
          {collapsible && children && (
            <button type="button" className={`au-chevron ${open ? "" : "shut"}`} onClick={() => setOpen(!open)} title={open ? "Hide" : "Expand"}>
              <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M1 5l4-4 4 4" /></svg>
            </button>
          )}
        </div>
        {(summary || error) && <span className={`au-summary ${error ? "error" : ""}`} title={error || summary}>{error || summary}</span>}
        {onReset && (
          <button type="button" className="au-iconbtn" title="Reset" disabled={resetDisabled} onClick={onReset}>
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M2.5 7a4.5 4.5 0 1 0 1.4-3.3" /><path d="M3.6 1.4v2.6h2.6" /></svg>
          </button>
        )}
        {keyframe}
      </div>
      {body && <div className={`au-body ${wide ? "wide" : ""}`}>{children}</div>}
    </section>
  );
}

// Previous keyframe, add / delete, next keyframe for one property.
export function Keyframes({ segment, path, value }) {
  const time = useEditor((s) => s.time);
  const local = time - segment.start;
  const keys = segment.keyframes?.[path] || [];
  const on = hasKeyAt(segment.keyframes, path, local);
  const previous = [...keys].reverse().find((k) => k.t < local - 1000);
  const next = keys.find((k) => k.t > local + 1000);
  const go = (key) => useEditor.getState().setTime(segment.start + key.t);
  const toggle = () => {
    const s = useEditor.getState();
    const inside = clamp(local, 0, segment.duration);
    // An empty list (not a missing one) so the change survives the patch merge.
    const list = on
      ? keys.filter((k) => Math.abs(k.t - local) > 1000)
      : setKey(segment.keyframes, path, inside, value ?? animatedValue(segment, path, inside) ?? 0)[path];
    s.update(segment.id, { keyframes: { ...(segment.keyframes || {}), [path]: list } });
  };
  return (
    <span className="au-kf">
      <button type="button" className="arrow" title="Last keyframe" disabled={!previous} onClick={() => go(previous)}>
        <svg width="6" height="10" viewBox="0 0 6 10" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M5 1L1 5l4 4" /></svg>
      </button>
      <button type="button" className={`diamond ${on ? "on" : ""}`} title={on ? "Delete keyframe" : "Add keyframe"} onClick={toggle}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.2"><path d="M6 1.2L10.8 6 6 10.8 1.2 6z" /></svg>
      </button>
      <button type="button" className="arrow" title="Next keyframe" disabled={!next} onClick={() => go(next)}>
        <svg width="6" height="10" viewBox="0 0 6 10" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M1 1l4 4-4 4" /></svg>
      </button>
    </span>
  );
}

export function NumberBox({ value, min, max, step = 1, decimals = 0, unit = "", onChange, format, disabled }) {
  const shown = format?.(value) ?? `${Number(value).toFixed(decimals)}${unit}`;
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  const box = useRef(null);
  const latest = useRef({});
  useEffect(() => { if (!editing) setText(shown); }, [shown, editing]);
  const set = (v) => onChange(clamp(Number(v.toFixed(Math.max(decimals, 3))), min, max));
  const nudge = (direction, big) => set(Number(value) + direction * step * (big ? 10 : 1));
  latest.current = { nudge };
  // Wheel needs a non-passive listener so the panel does not scroll.
  useEffect(() => {
    const el = box.current;
    const wheel = (e) => { e.preventDefault(); latest.current.nudge(e.deltaY < 0 ? 1 : -1, e.shiftKey); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const commit = () => {
    setEditing(false);
    const n = parseFloat(text);
    if (Number.isFinite(n) && text !== shown) set(n);
    else setText(shown);
  };
  return (
    <div className={`au-box ${disabled ? "disabled" : ""}`} ref={box}>
      <div className="au-field">
        <input value={text} disabled={disabled} onFocus={(e) => { setEditing(true); e.target.select(); }} onChange={(e) => setText(e.target.value)} onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setEditing(false); nudge(e.key === "ArrowUp" ? 1 : -1, e.shiftKey); }
            e.stopPropagation();
          }} />
      </div>
      <div className="au-stepper">
        {[1, -1].map((d) => (
          <button type="button" key={d} tabIndex={-1} onClick={(e) => nudge(d, e.shiftKey)}>
            <svg width="8" height="5" viewBox="0 0 8 5" fill="none" stroke="currentColor" strokeWidth="1.1"><path d={d > 0 ? "M1 4l3-3 3 3" : "M1 1l3 3 3-3"} /></svg>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Track({ value, min, max, step = 1, center = null, ticks = null, onChange, disabled }) {
  const ref = useRef(null);
  const at = (v) => ((clamp(v, min, max) - min) / (max - min || 1)) * 100;
  const pick = (clientX) => {
    const rect = ref.current.getBoundingClientRect();
    let v = min + clamp((clientX - rect.left) / rect.width, 0, 1) * (max - min);
    const snaps = ticks || (center != null ? [center] : []);
    for (const s of snaps) if (Math.abs((at(v) - at(s)) / 100) * rect.width < (ticks ? 5 : 3)) v = s;
    v = Math.round((v - min) / step) * step + min;
    onChange(clamp(Number(v.toFixed(3)), min, max));
  };
  const down = (e) => {
    e.preventDefault();
    pick(e.clientX);
    const move = (ev) => pick(ev.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const from = center != null ? at(center) : 0;
  const to = at(value);
  return (
    <div className={`au-slider ${disabled ? "disabled" : ""}`} ref={ref} onPointerDown={down}>
      <div className="au-track" />
      {center != null && <div className="au-tick" style={{ left: `${from}%` }} />}
      {ticks?.map((t) => <div key={t} className="au-tick" style={{ left: `${at(t)}%` }} />)}
      <div className="au-fill" style={{ left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%` }} />
      <div className="au-handle" style={{ left: `${to}%` }} />
    </div>
  );
}

// Two-line parameter: label, then slider, value box and the keyframe column.
// `keyframe` is the control, true for an empty column, or nothing.
export function Param({ label, value, min, max, step = 1, decimals = 0, unit = "", center, ticks, onChange, keyframe, defaultValue, format, disabled }) {
  return (
    <div>
      {label && <span className="au-label" title="Double-click to reset" onDoubleClick={() => defaultValue != null && onChange(defaultValue)}>{label}</span>}
      <div className="au-line">
        <Track value={value} min={min} max={max} step={step} center={center} ticks={ticks} onChange={onChange} disabled={disabled} />
        <NumberBox value={value} min={min} max={max} step={step} decimals={decimals} unit={unit} onChange={onChange} format={format} disabled={disabled} />
        {keyframe === true ? <span className="au-kf" /> : keyframe}
      </div>
    </div>
  );
}

export function Combo({ value, options, onChange, disabled, placeholder = "", width, title, className = "au-grow", children }) {
  const [rect, setRect] = useState(null);
  const current = options.find((o) => o.value === value);
  const height = Math.min(196, options.length * 32 + 8);
  const up = rect && rect.bottom + 8 + height > window.innerHeight;
  return (
    <>
      <button type="button" className={children ? className : `au-combo ${className}`} style={width ? { width } : null} disabled={disabled} title={title}
        onClick={(e) => setRect(e.currentTarget.getBoundingClientRect())}>
        {children || (
          <>
            <span>{current?.label ?? placeholder}</span>
            <svg width="14" height="8" viewBox="0 0 14 8" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M3 2l4 4 4-4" /></svg>
          </>
        )}
      </button>
      {rect && createPortal(
        <>
          <div className="au-popup-shield" onPointerDown={() => setRect(null)} />
          <div className="au-popup" style={{ left: Math.min(rect.left, window.innerWidth - Math.max(rect.width, 160) - 8), minWidth: Math.max(rect.width, 120), top: up ? Math.max(8, rect.top - 8 - height) : rect.bottom + 8 }}>
            {options.map((o) => (
              <button type="button" key={o.value} className={`au-option ${o.value === value ? "on" : ""}`} onClick={() => { setRect(null); onChange(o.value); }}>{o.label}</button>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}

export function Switch({ on, onChange, disabled }) {
  return <button type="button" role="switch" aria-checked={on} className={`au-switch ${on ? "on" : ""}`} disabled={disabled} onClick={() => onChange(!on)} />;
}

export function Segmented({ value, options, onChange }) {
  return (
    <div className="au-segmented">
      {options.map(([id, label]) => <button type="button" key={id} className={value === id ? "on" : ""} title={label} onClick={() => onChange(id)}>{label}</button>)}
    </div>
  );
}

export { Icon };
