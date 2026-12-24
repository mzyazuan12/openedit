// Time ruler: adaptive ticks, markers and the in/out range handles.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import * as ops from "../../engine/ops.js";
import { formatTimecode, projectDuration, US } from "../../engine/project.js";
import { LEFT, RULER, dragPointer } from "./geometry.js";
import { seek, stopShuttle } from "./transport.js";
import { useTimelineUI } from "./ui.js";

function tickStep(zoom, fps) {
  const frames = [1, 2, 5, 10, 15].map((n) => ({ seconds: n / fps, minor: n === 1 ? 1 : n === 2 ? 2 : 5 }));
  const longer = [[1, 5], [2, 4], [3, 3], [5, 5], [10, 5], [15, 3], [30, 3], [60, 6], [120, 4], [180, 6], [300, 5], [600, 5], [1800, 6], [3600, 6]].map(([seconds, minor]) => ({ seconds, minor }));
  return [...frames, ...longer].find((step) => step.seconds * zoom >= 80) || longer[longer.length - 1];
}

function label(t, fps) {
  const whole = Math.floor(t + 1e-6);
  const frame = Math.round((t - whole) * fps);
  if (frame > 0 && frame < Math.round(fps)) return `${frame}f`;
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const pad = (n) => String(n).padStart(2, "0");
  return `${h ? `${pad(h)}:` : ""}${pad(m)}:${pad(whole % 60)}`;
}

export function Ruler({ width, view, scrollRef, snapTime, onSnap }) {
  const project = useEditor((s) => s.project);
  const zoom = useEditor((s) => s.zoom);
  const range = useEditor((s) => s.range);
  const canvasRef = useRef(null);
  const [hover, setHover] = useState(null); // frame number under the pointer
  const fps = project.fps || 30;

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, view.width);
    canvas.width = w * dpr;
    canvas.height = RULER * dpr;
    canvas.style.width = `${w}px`;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.font = "10px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textBaseline = "top";
    const step = tickStep(zoom, fps);
    const first = Math.max(0, Math.floor((view.left - LEFT) / (step.seconds * zoom)) - 1);
    const last = Math.ceil((view.left + w - LEFT) / (step.seconds * zoom)) + 1;
    for (let i = first; i <= last; i += 1) {
      const t = i * step.seconds;
      const x = Math.round(LEFT + t * zoom - view.left) + 0.5;
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(x, RULER - 8, 1, 8);
      ctx.fillStyle = "#6C6C6C";
      ctx.fillText(label(t, fps), x + 4, 4);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      for (let k = 1; k < step.minor; k += 1) {
        ctx.fillRect(Math.round(LEFT + (t + (step.seconds * k) / step.minor) * zoom - view.left) + 0.5, RULER - 4, 1, 4);
      }
    }
  }, [zoom, fps, view.left, view.width]);

  const localX = (e) => e.clientX - scrollRef.current.getBoundingClientRect().left + scrollRef.current.scrollLeft;
  const toTime = (x) => Math.max(0, ((x - LEFT) / zoom) * US);
  const toX = (t) => LEFT + (t / US) * zoom;

  const scrub = (event) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    stopShuttle();
    const go = (e) => seek(snapTime(toTime(localX(e)), e, { playhead: false }));
    go(event);
    dragPointer(go, () => onSnap(null));
  };

  const markerMenu = (event, marker) => {
    event.preventDefault();
    event.stopPropagation();
    const ui = useTimelineUI.getState();
    const state = () => useEditor.getState();
    const items = marker
      ? [
          { label: "Edit marker", onClick: () => ui.openDialog({ type: "marker", id: marker.id }) },
          { label: "Delete marker", onClick: () => state().commit(ops.removeMarker(state().project, marker.id), { label: "Delete marker" }) },
          { label: "Delete all markers in timeline", onClick: () => state().commit(ops.clearMarkers(state().project), { label: "Delete markers" }) },
          { separator: true },
          { label: "Marker list", onClick: () => ui.openDialog({ type: "markers" }) },
        ]
      : [
          { label: "Add marker", shortcut: "M", onClick: () => state().commit(ops.addMarker(state().project, toTime(localX(event))), { label: "Marker" }) },
          { label: "Marker list", onClick: () => ui.openDialog({ type: "markers" }) },
          { label: "Delete all markers in timeline", disabled: !project.markers.length, onClick: () => state().commit(ops.clearMarkers(state().project), { label: "Delete markers" }) },
          { separator: true },
          { label: "Set range start", shortcut: "I", onClick: () => useEditor.setState({ range: { ...(state().range || {}), start: toTime(localX(event)) } }) },
          { label: "Set range end", shortcut: "O", onClick: () => useEditor.setState({ range: { ...(state().range || {}), end: toTime(localX(event)) } }) },
          { label: "Cancel range", shortcut: "⌥X", disabled: !range, onClick: () => useEditor.setState({ range: null }) },
        ];
    ui.openMenu(event.clientX, event.clientY, items);
  };

  const dragMarker = (event, marker) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const base = useEditor.getState().project;
    const x0 = event.clientX;
    let moved = false;
    dragPointer(
      (e) => {
        if (!moved && Math.abs(e.clientX - x0) < 3) return;
        moved = true;
        const t = snapTime(toTime(localX(e)), e, { markers: false });
        useEditor.getState().commit(ops.updateMarker(base, marker.id, { time: t }), { mergeKey: `marker:${marker.id}`, label: "Move marker", base });
      },
      () => {
        onSnap(null);
        if (!moved) seek(marker.time);
      },
    );
  };

  const dragRange = (event, edge) => {
    event.stopPropagation();
    dragPointer(
      (e) => {
        const current = useEditor.getState().range || {};
        let t = Math.round(snapTime(toTime(localX(e)), e));
        const end = current.end ?? projectDuration(useEditor.getState().project);
        if (edge === "start") t = Math.min(t, end - 1000);
        else t = Math.max(t, (current.start ?? 0) + 1000);
        useEditor.setState({ range: { ...current, [edge]: t } });
      },
      () => onSnap(null),
    );
  };

  const frameWidth = zoom / fps;
  return (
    <div className="tl-ruler" style={{ width }} onPointerDown={scrub} onContextMenu={(e) => markerMenu(e, null)}
      onPointerMove={(e) => setHover(frameWidth >= 6 ? Math.floor(toTime(localX(e)) / (US / fps)) : null)} onPointerLeave={() => setHover(null)}>
      {hover != null && frameWidth >= 6 && <div className="tl-frameblock" style={{ left: LEFT + hover * frameWidth, width: frameWidth }} />}
      <canvas ref={canvasRef} style={{ left: view.left }} />
      {range && ["start", "end"].map((edge) => range[edge] != null && (
        <div key={edge} className="tl-rangetab" style={{ left: toX(range[edge]) }} title={edge === "start" ? "Range start" : "Range end"} onPointerDown={(e) => dragRange(e, edge)} />
      ))}
      {project.markers.map((m) => (
        <div key={m.id} className="tl-marker" style={{ left: toX(m.time), color: m.color }} title={[m.label || formatTimecode(m.time, fps), m.note].filter(Boolean).join("\n")}
          onPointerDown={(e) => dragMarker(e, m)} onContextMenu={(e) => markerMenu(e, m)} onDoubleClick={() => useTimelineUI.getState().openDialog({ type: "marker", id: m.id })}>
          <svg width="10" height="12" viewBox="0 0 10 12"><path d="M1 1h8v7l-4 3.500L1 8z" fill="currentColor" /></svg>
        </div>
      ))}
    </div>
  );
}

// Keeps the ruler's canvas in step with the scroll position and size.
export function useViewport(ref) {
  const [view, setView] = useState({ left: 0, width: 800, height: 200 });
  useEffect(() => {
    const el = ref.current;
    let raf = 0;
    const read = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setView({ left: el.scrollLeft, width: el.clientWidth, height: el.clientHeight }));
    };
    const observer = new ResizeObserver(read);
    observer.observe(el);
    el.addEventListener("scroll", read, { passive: true });
    read();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      el.removeEventListener("scroll", read);
    };
  }, [ref]);
  return view;
}
