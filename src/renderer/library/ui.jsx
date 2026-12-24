// Shared pieces of the library panels: sections, cards and dialogs, at the
// material panel's card sizes.

import { useEffect, useRef, useState } from "react";
import "./library.css";

export function Section({ title, action = null, children }) {
  return (
    <section className="lib-section">
      <div className="lib-section-h"><span>{title}</span>{action}</div>
      {children}
    </section>
  );
}

export function Cards({ kind = "square", children }) {
  return <div className={`lib-cards ${kind}`}>{children}</div>;
}

// The whole card adds on click; `progress` (0..1) covers it while rendering.
export function Card({ title, onClick, onDragStart, progress = null, selected = false, tools = null, children, onHover }) {
  return (
    <div className="lib-card">
      <div
        className={`lib-thumb ${selected ? "on" : ""}`} role="button" tabIndex={0} title={title}
        draggable={Boolean(onDragStart)} onDragStart={onDragStart}
        onClick={progress == null ? onClick : undefined}
        onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget && progress == null) onClick?.(); }}
        onPointerEnter={() => onHover?.(true)} onPointerLeave={() => onHover?.(false)}
      >
        {children}
        {progress != null && <span className="lib-progress">{Math.round(progress * 100)}%</span>}
        {progress == null && <span className="lib-add" aria-hidden="true">+</span>}
        {tools && <span className="lib-tools" onClick={(e) => e.stopPropagation()}>{tools}</span>}
      </div>
      <div className="lib-title">{title}</div>
    </div>
  );
}

// A canvas preview drawn by draw(ctx, width, height, seconds); it plays only
// while the pointer is over the card.
export function Preview({ draw, width, height, seconds = 0, still = 0.3, playing = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const ctx = ref.current.getContext("2d");
    const paint = (t) => {
      ctx.save();
      ctx.clearRect(0, 0, width, height);
      draw(ctx, width, height, t);
      ctx.restore();
    };
    if (!playing || !seconds) {
      paint(still * seconds);
      return undefined;
    }
    let frame = 0;
    const began = performance.now();
    const tick = (now) => {
      paint(((now - began) / 1000) % seconds);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [draw, width, height, seconds, still, playing]);
  return <canvas ref={ref} width={width} height={height} />;
}

export function Search({ value, onChange, placeholder }) {
  return (
    <input className="lib-search" type="search" placeholder={placeholder} value={value}
      onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
  );
}

export function Dialog({ title, onClose, footer, children, width = 353 }) {
  useEffect(() => {
    const key = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <div className="lib-veil">
      <div className="lib-dialog" role="dialog" aria-label={title} style={{ width }} onKeyDown={(e) => e.stopPropagation()}>
        <div className="lib-dialog-h">{title}</div>
        <div className="lib-dialog-b">{children}</div>
        <div className="lib-dialog-f">{footer}</div>
      </div>
    </div>
  );
}

export const Button = ({ primary = false, ...props }) => <button type="button" className={`lib-btn ${primary ? "primary" : ""}`} {...props} />;

// A name that turns into a text field.
export function Renamable({ value, onRename, editing, onDone }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value, editing]);
  if (!editing) return <span className="lib-name">{value}</span>;
  const commit = () => {
    if (text.trim() && text.trim() !== value) onRename(text.trim());
    onDone();
  };
  return (
    <input className="lib-input" autoFocus value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") commit(); if (e.key === "Escape") onDone(); }} />
  );
}
