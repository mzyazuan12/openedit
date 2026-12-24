import { useEffect, useRef, useState } from "react";
import "./export.css";

// Drop-down: 22 px trigger, popup 4 px below with 28 px rows and a tick on the
// chosen one. options: [[value, label]].
export function Combo({ value, options, onChange, width, fill = false, disabled = false, label, visible = 6 }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    const key = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);

  const current = options.find(([v]) => v === value);
  const toggle = () => {
    const box = ref.current.getBoundingClientRect();
    const height = Math.min(visible, options.length) * 32 + 12;
    setUp(box.bottom + height + 8 > window.innerHeight && box.top > height + 8);
    setOpen((o) => !o);
  };

  return (
    <div className={`xp-combo ${fill ? "fill" : ""}`} ref={ref} style={{ width }}>
      <button type="button" className="xp-combo-t" disabled={disabled} onClick={toggle} aria-haspopup="listbox" aria-expanded={open} aria-label={label}>
        <span>{current ? current[1] : ""}</span>
        <svg width="14" height="8" viewBox="0 0 14 8" style={{ transform: open ? "rotate(180deg)" : "none" }}><path d="M3 1.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
      </button>
      {open && (
        <div className={`xp-pop ${up ? "up" : ""}`} role="listbox" style={{ maxHeight: visible * 32 + 12 }}>
          {options.map(([v, l]) => (
            <button type="button" role="option" aria-selected={v === value} key={v} onClick={() => { onChange(v); setOpen(false); }}>
              <span className="xp-tick">{v === value && <svg width="14" height="14" viewBox="0 0 14 14"><path d="M2.5 7.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>}</span>
              {l}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
