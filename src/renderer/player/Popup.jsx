// A small floating panel anchored to its button. It closes on an outside click
// or Escape.

import { useEffect, useLayoutEffect, useRef } from "react";

export function Popup({ open, onClose, className = "", trigger, children }) {
  const ref = useRef(null);
  const panel = useRef(null);
  // Never taller than the room between the button and the window's edge.
  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    const anchor = ref.current.getBoundingClientRect();
    const room = className.startsWith("up") ? anchor.top - 12 : window.innerHeight - anchor.bottom - 12;
    panel.current.style.maxHeight = `${Math.max(120, Math.min(560, room))}px`;
  });
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => {
      if (!ref.current?.contains(e.target)) onClose();
    };
    const key = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open, onClose]);
  return (
    <span className="ply-anchor" ref={ref}>
      {trigger}
      {open && <div ref={panel} className={`ply-pop ${className}`}>{children}</div>}
    </span>
  );
}
