// Controls of the text panels, sized like the reference inspector: 72 px value
// box with stepper, 2 px slider track, 22 px rows, 62 px tiles.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TextIcon } from "./icons.jsx";
import "./text.css";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const decimals = (step) => (String(step).split(".")[1] || "").length;
const round = (v, step) => Number(v.toFixed(Math.max(decimals(step), 0)));

export function Slider({ value, min, max, step = 1, onChange, centered = false, disabled = false }) {
  const ref = useRef(null);
  const at = (clientX) => {
    const box = ref.current.getBoundingClientRect();
    let v = min + clamp((clientX - box.left) / box.width, 0, 1) * (max - min);
    if (centered && Math.abs(v - (min + max) / 2) < (max - min) * 0.012) v = (min + max) / 2;
    onChange(round(Math.round(v / step) * step, step));
  };
  const down = (event) => {
    if (disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    at(event.clientX);
  };
  const ratio = (clamp(value ?? min, min, max) - min) / (max - min || 1);
  const from = centered ? 0.5 : 0;
  return (
    <div ref={ref} className={`txt-slider ${disabled ? "off" : ""}`} onPointerDown={down} onPointerMove={(e) => e.currentTarget.hasPointerCapture?.(e.pointerId) && at(e.clientX)}>
      <div className="txt-track" />
      <div className="txt-fill" style={{ left: `${Math.min(from, ratio) * 100}%`, width: `${Math.abs(ratio - from) * 100}%` }} />
      {centered && <div className="txt-tick" />}
      <div className="txt-handle" style={{ left: `calc(${ratio * 100}% - 4px)` }} />
    </div>
  );
}

export function ValueBox({ value, min, max, step = 1, onChange, suffix = "", typedMax = max, disabled = false, width = 72, mixed = false, label }) {
  const shown = mixed ? "-" : String(round(Number(value) || 0, step));
  const [draft, setDraft] = useState(null);
  const latest = useRef(value);
  latest.current = value;
  const nudge = (direction, big) => !disabled && onChange(clamp(round((Number(latest.current) || 0) + direction * step * (big ? 10 : 1), step), min, typedMax));
  const commit = () => {
    if (draft == null) return;
    const n = parseFloat(draft);
    if (Number.isFinite(n)) onChange(clamp(n, min, typedMax));
    setDraft(null);
  };
  const timer = useRef(null);
  const hold = (direction) => (event) => {
    nudge(direction, event.shiftKey);
    timer.current = setTimeout(() => (timer.current = setInterval(() => nudge(direction), 60)), 350);
  };
  const release = () => {
    clearTimeout(timer.current);
    clearInterval(timer.current);
  };
  useEffect(() => release, []);
  return (
    <span className={`txt-value ${disabled ? "off" : ""}`} style={{ width }}>
      <input
        aria-label={label}
        disabled={disabled}
        value={draft ?? `${shown}${mixed ? "" : suffix}`}
        onFocus={(e) => { setDraft(shown); requestAnimationFrame(() => e.target.select()); }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setDraft(null);
            nudge(e.key === "ArrowUp" ? 1 : -1, e.shiftKey);
          }
          e.stopPropagation();
        }}
        onWheel={(e) => nudge(e.deltaY < 0 ? 1 : -1, e.shiftKey)}
      />
      <span className="txt-stepper">
        <button tabIndex={-1} onPointerDown={hold(1)} onPointerUp={release} onPointerLeave={release}><TextIcon name="up" size={10} /></button>
        <button tabIndex={-1} onPointerDown={hold(-1)} onPointerUp={release} onPointerLeave={release}><TextIcon name="down" size={10} /></button>
      </span>
    </span>
  );
}

// Label line, then slider + value box (+ keyframe).
export function SliderBlock({ label, value, min, max, step = 1, onChange, suffix, typedMax, keyframe, centered, disabled, reset }) {
  return (
    <div className="txt-sblock">
      <div className="txt-slabel" onDoubleClick={() => reset != null && onChange(reset)}>{label}</div>
      <div className="txt-sline">
        <Slider value={value} min={min} max={max} step={step} onChange={onChange} centered={centered} disabled={disabled} />
        <ValueBox label={label} value={value} min={min} max={max} typedMax={typedMax ?? max} step={step} suffix={suffix} onChange={onChange} disabled={disabled} />
        {keyframe !== undefined && <span className="txt-kfslot">{keyframe}</span>}
      </div>
    </div>
  );
}

export function Row({ label, children, keyframe, onDoubleClick, title }) {
  return (
    <div className="txt-row" title={title}>
      <span className="txt-rlabel" onDoubleClick={onDoubleClick}>{label}</span>
      <span className="txt-rbody">{children}</span>
      {keyframe !== undefined && <span className="txt-kfslot">{keyframe}</span>}
    </div>
  );
}

export function Checkbox({ checked, onChange, label, disabled = false }) {
  return (
    <button type="button" className={`txt-check ${checked ? "on" : ""}`} disabled={disabled} role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)} title={label ? undefined : checked ? "Turn off" : "Turn on"}>
      <span className="txt-box">{checked && <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 5.2l2 2 4-4.4" fill="none" stroke="#fff" strokeWidth="1.6" /></svg>}</span>
      {label && <span>{label}</span>}
    </button>
  );
}

// Collapsible section header with optional enable checkbox, reset and keyframe.
export function Group({ title, checked, onCheck, onReset, keyframe, right, children, defaultOpen = true }) {
  const checkable = onCheck !== undefined;
  const [open, setOpen] = useState(defaultOpen);
  const expanded = checkable ? checked && open : open;
  return (
    <section className="txt-group">
      <header className="txt-ghead">
        {checkable && <Checkbox checked={checked} onChange={(on) => { setOpen(true); onCheck(on); }} />}
        <button type="button" className="txt-gtitle" title={expanded ? "Hide" : "Expand"} onClick={() => setOpen(!open)}>
          {title}
          <TextIcon name="chevron" size={16} style={{ transform: expanded ? "none" : "rotate(-90deg)", color: "#808080" }} />
        </button>
        <span className="txt-gright">
          {right}
          {onReset && <button type="button" className="txt-icon" title="Reset" disabled={checkable && !checked} onClick={onReset}><TextIcon name="reset" /></button>}
          {keyframe}
        </span>
      </header>
      {expanded && <div className="txt-gbody">{children}</div>}
    </section>
  );
}

export function Segmented({ items, value, onChange }) {
  return (
    <div className="txt-seg-block">
      <div className={`txt-seg ${items.length === 1 ? "single" : ""}`}>
        {items.map((item) => (
          <button key={item.id} type="button" className={value === item.id ? "on" : ""} onClick={() => onChange(item.id)} title={item.label}>{item.label}</button>
        ))}
      </div>
    </div>
  );
}

export function Chips({ items, value, onChange }) {
  return (
    <div className="txt-chips">
      {items.map((item) => <button key={item.id} type="button" className={value === item.id ? "on" : ""} onClick={() => onChange(item.id)}>{item.label}</button>)}
    </div>
  );
}

export function Switch({ on, onChange, disabled }) {
  return <button type="button" role="switch" aria-checked={on} disabled={disabled} className={`txt-switch ${on ? "on" : ""}`} onClick={() => onChange(!on)}><i /></button>;
}

// Floating panel under an anchor, kept inside the window.
function Popup({ anchor, onClose, children, width }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -9999, top: 0 });
  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    const h = ref.current.offsetHeight;
    const w = ref.current.offsetWidth;
    const below = a.bottom + 4 + h <= window.innerHeight - 8;
    setPos({ left: clamp(a.left, 8, window.innerWidth - w - 8), top: below ? a.bottom + 4 : Math.max(8, a.top - h - 4) });
  }, [anchor, children]);
  useEffect(() => {
    const down = (e) => !ref.current?.contains(e.target) && !anchor.contains(e.target) && onClose();
    const key = (e) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [anchor, onClose]);
  return createPortal(<div ref={ref} className="txt-popup" style={{ ...pos, width }}>{children}</div>, document.body);
}

export function Combo({ value, options, onChange, width = "100%", searchable = false, renderOption, placeholder = "", disabled = false }) {
  const [anchor, setAnchor] = useState(null);
  const [query, setQuery] = useState("");
  const list = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const current = list.find((o) => o.value === value);
  const shown = query ? list.filter((o) => o.label.toLowerCase().includes(query.toLowerCase())) : list;
  return (
    <>
      <button type="button" className="txt-combo" style={{ width }} disabled={disabled} title={current?.label} onClick={(e) => { setQuery(""); setAnchor(anchor ? null : e.currentTarget); }}>
        <span>{current?.label ?? placeholder}</span>
        <TextIcon name={anchor ? "up" : "down"} size={12} />
      </button>
      {anchor && (
        <Popup anchor={anchor} onClose={() => setAnchor(null)} width={Math.max(anchor.offsetWidth, 120)}>
          {searchable && <input autoFocus className="txt-popsearch" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />}
          <div className="txt-options">
            {shown.map((o) => (
              <button key={o.value} type="button" className={o.value === value ? "on" : ""} onClick={() => { onChange(o.value); setAnchor(null); }}>
                <span className="txt-tickcol">{o.value === value ? "✓" : ""}</span>
                {renderOption ? renderOption(o) : <span>{o.label}</span>}
              </button>
            ))}
            {!shown.length && <div className="txt-empty">No content</div>}
          </div>
        </Popup>
      )}
    </>
  );
}

// ---- colour ----------------------------------------------------------------

export function toHex(value) {
  if (Array.isArray(value)) return `#${value.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
  const v = String(value || "#ffffff");
  if (/^#[0-9a-f]{6}/i.test(v)) return v.slice(0, 7).toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join("")}`;
  return "#ffffff";
}

function hexToHsv(hex) {
  const n = parseInt(toHex(hex).slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max ? d / max : 0, v: max };
}

function hsvToHex({ h, s, v }) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, "0");
  };
  return `#${f(5)}${f(3)}${f(1)}`;
}

const SWATCH_KEY = "openedit.textColors";
const BASE_SWATCHES = ["#ffffff", "#000000", "#7a7a7a", "#ffde00", "#ff9f1c", "#e5383b", "#ff4d9d", "#b23cfd", "#7c6cff", "#2f6bff", "#2fc4ff", "#22d3b0", "#5cff8a", "#8ac926", "#f3e3bd", "#8a5a12"];
const loadSwatches = () => {
  try {
    return JSON.parse(localStorage.getItem(SWATCH_KEY)) || [];
  } catch {
    return [];
  }
};

function drag2d(event, apply) {
  const target = event.currentTarget;
  target.setPointerCapture(event.pointerId);
  const box = target.getBoundingClientRect();
  const at = (e) => apply(clamp((e.clientX - box.left) / box.width, 0, 1), clamp((e.clientY - box.top) / box.height, 0, 1));
  at(event);
  target.onpointermove = at;
  target.onpointerup = () => (target.onpointermove = null);
}

function ColorPicker({ value, onChange }) {
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const [hex, setHex] = useState(toHex(value));
  const [saved, setSaved] = useState(loadSwatches);
  const apply = (next) => {
    setHsv(next);
    const out = hsvToHex(next);
    setHex(out);
    onChange(out);
  };
  const pick = (out) => {
    setHsv(hexToHsv(out));
    setHex(toHex(out));
    onChange(toHex(out));
  };
  const store = (list) => {
    setSaved(list);
    localStorage.setItem(SWATCH_KEY, JSON.stringify(list));
  };
  const eyedrop = async () => {
    try {
      const result = await new window.EyeDropper().open();
      pick(result.sRGBHex);
    } catch {
      // Cancelled.
    }
  };
  return (
    <div className="txt-picker">
      <div className="txt-sv" style={{ background: `linear-gradient(to top,#000,transparent), linear-gradient(to right,#fff,hsl(${hsv.h} 100% 50%))` }} onPointerDown={(e) => drag2d(e, (x, y) => apply({ ...hsv, s: x, v: 1 - y }))}>
        <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <div className="txt-huerow">
        <div className="txt-hue" onPointerDown={(e) => drag2d(e, (x) => apply({ ...hsv, h: x * 359.9 }))}>
          <i style={{ left: `${(hsv.h / 360) * 100}%` }} />
        </div>
        {typeof window !== "undefined" && window.EyeDropper && <button type="button" className="txt-dropper" title="Pick a colour from the screen" onClick={eyedrop}><TextIcon name="eyedropper" /></button>}
      </div>
      <div className="txt-hexrow">
        <span>Hex</span>
        <input value={hex} spellCheck={false} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => {
          setHex(e.target.value);
          const m = e.target.value.trim().match(/^#?([0-9a-f]{6})$/i);
          if (m) pick(`#${m[1]}`);
        }} />
      </div>
      <div className="txt-divider" />
      <div className="txt-swatches">
        {[...BASE_SWATCHES, ...saved].map((c, i) => (
          <button key={`${c}-${i}`} type="button" style={{ background: c }} title={i >= BASE_SWATCHES.length ? `${c} (right-click to delete)` : c} onClick={() => pick(c)}
            onContextMenu={(e) => { e.preventDefault(); if (i >= BASE_SWATCHES.length) store(saved.filter((_, j) => j !== i - BASE_SWATCHES.length)); }} />
        ))}
        <button type="button" className="add" title="Save current colour" onClick={() => !saved.includes(hex) && store([...saved, hex].slice(-20))}><TextIcon name="plus" size={10} /></button>
      </div>
    </div>
  );
}

export function ColorCombo({ value, onChange }) {
  const [anchor, setAnchor] = useState(null);
  return (
    <>
      <button type="button" className="txt-colorcombo" title={toHex(value)} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <span style={{ background: toHex(value) }} />
        <TextIcon name={anchor ? "up" : "down"} size={12} />
      </button>
      {anchor && (
        <Popup anchor={anchor} onClose={() => setAnchor(null)} width={250}>
          <ColorPicker value={value} onChange={onChange} />
        </Popup>
      )}
    </>
  );
}

export function TileGrid({ children }) {
  return <div className="txt-tiles">{children}</div>;
}

export function Tile({ selected, onClick, label, title, children, badge, ...rest }) {
  return (
    <div className="txt-tilecell">
      <button type="button" className={`txt-tile ${selected ? "on" : ""}`} onClick={onClick} title={title || label} {...rest}>{children}{badge}</button>
      {label && <div className="txt-tilename">{label}</div>}
    </div>
  );
}
