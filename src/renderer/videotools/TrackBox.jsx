// The box drawn over the player to pick what to track, in canvas pixels.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor } from "../store.js";
import "./videotools.css";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const defaultBox = (canvas) => {
  const side = Math.round(Math.min(canvas.width, canvas.height) * 0.2);
  return { x: (canvas.width - side) / 2, y: (canvas.height - side) / 2, w: side, h: side };
};

// Where the preview canvas sits inside the player, followed while mounted.
function useCanvasRect() {
  const [state, setState] = useState(null);
  useEffect(() => {
    let frame;
    let last = "";
    const tick = () => {
      const host = document.querySelector(".player");
      const canvas = host?.querySelector("canvas");
      if (canvas) {
        const outer = host.getBoundingClientRect();
        const inner = canvas.getBoundingClientRect();
        const rect = { left: inner.left - outer.left - host.clientLeft, top: inner.top - outer.top - host.clientTop, width: inner.width, height: inner.height };
        const signature = `${rect.left},${rect.top},${rect.width},${rect.height}`;
        if (signature !== last) {
          last = signature;
          setState({ host, rect });
        }
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);
  return state;
}

export function TrackBox({ box, onChange }) {
  const canvas = useEditor((s) => s.project.canvas);
  const playing = useEditor((s) => s.playing);
  const target = useCanvasRect();
  if (!target || playing) return null;
  const { host, rect } = target;
  const scale = rect.width / canvas.width;

  const drag = (event, corner) => {
    event.preventDefault();
    event.stopPropagation();
    const from = { x: event.clientX, y: event.clientY };
    const start = { ...box };
    const move = (e) => {
      const dx = (e.clientX - from.x) / scale;
      const dy = (e.clientY - from.y) / scale;
      if (!corner) return onChange({ ...start, x: clamp(start.x + dx, -start.w / 2, canvas.width - start.w / 2), y: clamp(start.y + dy, -start.h / 2, canvas.height - start.h / 2) });
      const west = corner.includes("w");
      const north = corner.includes("n");
      const w = Math.max(24, start.w + (west ? -dx : dx));
      const h = Math.max(24, start.h + (north ? -dy : dy));
      onChange({ x: west ? start.x + start.w - w : start.x, y: north ? start.y + start.h - h : start.y, w, h });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return createPortal(
    <div className="vt-overlay" style={rect}>
      <div className="vt-box" style={{ left: box.x * scale, top: box.y * scale, width: box.w * scale, height: box.h * scale }} onPointerDown={(e) => drag(e, null)}>
        <b />
        {["nw", "ne", "sw", "se"].map((corner) => <i key={corner} className={corner} onPointerDown={(e) => drag(e, corner)} />)}
      </div>
    </div>,
    host
  );
}
