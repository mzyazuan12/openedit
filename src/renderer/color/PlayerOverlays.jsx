// Mask editing and colour picking on the player. Mounted inside .player, over
// the canvas; `rect` is the canvas rectangle in that box (CSS px).

import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { hub } from "../hub.js";
import { findSegment } from "../../engine/project.js";
import { applyKeyframes } from "../../engine/keyframes.js";
import { penPathData } from "../../engine/effects/mask/_matte.js";
import { Icon } from "./icons.jsx";
import { useOverlay, stopEyedropper } from "./overlayStore.js";
import { getPath, DRAWN_MASKS, LINE_MASKS } from "./model.js";
import { write } from "./edit.js";
import { toFrame, fromFrame, maskToFrame, frameToMask, pointToFrame, frameToPoint, outlinePath } from "./maskGeometry.js";
import "./color.css";

// The clip's box on the player, following its transform.
export function clipBox(project, segment, time, rect, canvasSpace = false) {
  if (canvasSpace) return { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2, width: rect.width, height: rect.height, rotation: 0, flipH: false, flipV: false };
  const material = project.materials[segment.materialId];
  const { width: pw, height: ph } = project.canvas;
  const k = rect.width / pw;
  const local = Math.min(segment.duration, Math.max(0, time - segment.start));
  const t = applyKeyframes(segment, local).transform || {};
  const w = (material?.width || 16) * (segment.crop?.w || 1);
  const h = (material?.height || 9) * (segment.crop?.h || 1);
  const base = Math.min(pw / w, ph / h);
  return {
    cx: rect.left + rect.width / 2 + (t.x || 0) * (rect.width / 2),
    cy: rect.top + rect.height / 2 + (t.y || 0) * (rect.height / 2),
    width: w * base * (t.scale ?? 1) * (t.scaleX ?? 1) * k,
    height: h * base * (t.scale ?? 1) * (t.scaleY ?? 1) * k,
    rotation: t.rotation || 0,
    flipH: Boolean(t.flipH),
    flipV: Boolean(t.flipV),
  };
}

export function useOverlayActive() {
  return useOverlay((s) => Boolean(s.mask || s.eyedropper));
}

export function PlayerOverlays({ rect }) {
  const mask = useOverlay((s) => s.mask);
  const eyedropper = useOverlay((s) => s.eyedropper);
  const project = useEditor((s) => s.project);
  const time = useEditor((s) => s.time);
  const target = eyedropper || mask;
  const segment = target && findSegment(project, target.segmentId)?.segment;
  // A paused player has to draw again once a canvas background picture loads.
  const pictures = [...new Set([project.canvas.background, ...project.tracks.flatMap((t) => t.segments.map((s) => s.background))].filter((b) => b?.type === "image" && b.image).map((b) => b.image))].join("\n");
  useEffect(() => {
    const player = hub.player;
    if (!player || !pictures) return;
    for (const path of pictures.split("\n")) {
      const material = { id: `bg:${path}`, path };
      if (!player.sources.image(material)) player.sources.images.get(material.id)?.addEventListener("load", () => player.requestRender(), { once: true });
    }
  }, [pictures]);
  useEffect(() => {
    if (!eyedropper) return;
    const escape = (e) => e.key === "Escape" && stopEyedropper();
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [eyedropper]);
  if (!rect || !segment || time < segment.start || time >= segment.start + segment.duration) return null;
  if (eyedropper) return <Eyedropper rect={rect} segment={segment} />;
  return <MaskEditor rect={rect} segment={segment} base={mask.base} canvasSpace={mask.canvas} />;
}

// ------------------------------------------------------------- eyedropper

function Eyedropper({ rect, segment }) {
  const eyedropper = useOverlay((s) => s.eyedropper);
  const pick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const { project, time } = useEditor.getState();
    const host = event.currentTarget.parentElement.getBoundingClientRect();
    const point = [event.clientX - host.left, event.clientY - host.top];
    const material = project.materials[segment.materialId];
    const player = hub.player;
    let source = null;
    if (material?.kind === "video") source = player?.sources.videos.get(segment.id)?.element;
    if (material?.kind === "image") source = player?.sources.images.get(material.id);
    let sx;
    let sy;
    if (source) {
      const box = clipBox(project, segment, time, rect);
      const [fx, fy] = toFrame(box, point);
      const u = fx / box.width;
      const v = fy / box.height;
      if (u < 0 || v < 0 || u > 1 || v > 1) return;
      const crop = segment.crop || { x: 0, y: 0, w: 1, h: 1 };
      sx = (crop.x + u * crop.w) * (source.videoWidth || source.naturalWidth);
      sy = (crop.y + v * crop.h) * (source.videoHeight || source.naturalHeight);
    } else {
      // Adjustment layers pick from the picture as shown.
      source = event.currentTarget.parentElement.parentElement.querySelector("canvas");
      sx = ((point[0] - rect.left) / rect.width) * source.width;
      sy = ((point[1] - rect.top) / rect.height) * source.height;
    }
    const probe = document.createElement("canvas");
    probe.width = 1;
    probe.height = 1;
    const context = probe.getContext("2d");
    context.drawImage(source, Math.max(0, sx - 2), Math.max(0, sy - 2), 5, 5, 0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    eyedropper.pick(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`);
    stopEyedropper();
  };
  return (
    <div className="clr-overlay" onDoubleClick={(e) => e.stopPropagation()}>
      <div className="clr-hit" style={{ position: "absolute", inset: 0, cursor: "crosshair" }} onPointerDown={pick} />
    </div>
  );
}

// ------------------------------------------------------------------ masks

function drag(event, onMove, onUp) {
  event.preventDefault();
  event.stopPropagation();
  const move = (e) => onMove(e);
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    onUp?.();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

function MaskEditor({ rect, segment, base, canvasSpace }) {
  const project = useEditor((s) => s.project);
  const time = useEditor((s) => s.time);
  const brush = useOverlay((s) => s.brush);
  const host = useRef(null);
  const [angle, setAngle] = useState(null);
  const [cursor, setCursor] = useState(null);
  const live = applyKeyframes(segment, time - segment.start);
  const mask = getPath(live, base);
  if (!mask?.id) return null;
  const box = clipBox(project, segment, time, rect, canvasSpace);
  const { width: w, height: h } = box;
  const id = mask.id;
  const set = (values, key) => write(segment.id, Object.fromEntries(Object.entries(values).map(([k, v]) => [`${base}.${k}`, v])), `${base}.${key}`);

  const local = (e) => {
    const bounds = host.current.getBoundingClientRect();
    return [e.clientX - bounds.left, e.clientY - bounds.top];
  };
  const framePoint = (e) => toFrame(box, local(e));
  const screen = (point) => fromFrame(box, point);
  const atMask = (offset) => screen(maskToFrame(mask, w, h, offset));

  const moveMask = (e) => {
    const start = framePoint(e);
    const center = [...mask.center];
    drag(e, (ev) => {
      const now = framePoint(ev);
      let x = center[0] + (now[0] - start[0]) / w;
      let y = center[1] + (now[1] - start[1]) / h;
      if (Math.abs(x - 0.5) < 0.01) x = 0.5;
      if (Math.abs(y - 0.5) < 0.01) y = 0.5;
      set({ center: [x, y] }, "center");
    });
  };
  const rotateMask = (e) => {
    const centre = screen([mask.center[0] * w, mask.center[1] * h]);
    const angleOf = (ev) => {
      const p = local(ev);
      return (Math.atan2(p[1] - centre[1], p[0] - centre[0]) * 180) / Math.PI;
    };
    const from = angleOf(e);
    const start = mask.rotation || 0;
    const sign = box.flipH !== box.flipV ? -1 : 1;
    setAngle(start);
    drag(e, (ev) => {
      let next = start + sign * (angleOf(ev) - from);
      const snapped = Math.round(next / 45) * 45;
      if (Math.abs(next - snapped) < 3) next = snapped;
      next = Math.round(next * 2) / 2;
      setAngle(next);
      set({ rotation: next }, "rotation");
    }, () => setAngle(null));
  };
  const sizeMask = (axisX, axisY) => (e) => {
    const start = [...mask.size];
    const startZoom = mask.zoom || 100;
    const d0 = Math.hypot(...frameToMask(mask, w, h, framePoint(e))) || 1;
    drag(e, (ev) => {
      const offset = frameToMask(mask, w, h, framePoint(ev));
      if (id === "text") return set({ zoom: Math.round(Math.min(500, Math.max(1, startZoom * (Math.hypot(...offset) / d0)))) }, "zoom");
      const next = [...start];
      if (axisX) next[0] = Math.max(1 / w, (Math.abs(offset[0]) * 2) / w);
      // Filmstrip bands sit either side of the centre line.
      if (axisY) next[1] = Math.max(1 / h, id === "filmstrip" ? Math.abs(offset[1]) - ((mask.params?.gap ?? 20) / 200) * h : Math.abs(offset[1]) * 2) / (id === "filmstrip" ? h : 1);
      if (axisY && id !== "filmstrip") next[1] = Math.max(1, Math.abs(offset[1]) * 2) / h;
      if (mask.ratioLock && !LINE_MASKS.has(id)) {
        const k = axisX ? next[0] / start[0] : next[1] / start[1];
        next[0] = start[0] * k;
        next[1] = start[1] * k;
      }
      return set({ size: next }, "size");
    });
  };
  const featherMask = (e) => {
    const start = mask.feather || 0;
    const y0 = frameToMask(mask, w, h, framePoint(e))[1];
    drag(e, (ev) => set({ feather: Math.round(Math.min(100, Math.max(0, start + ((y0 - frameToMask(mask, w, h, framePoint(ev))[1]) / 50) * 100))) }, "feather"));
  };
  const roundMask = (e) => {
    const start = mask.params?.radius || 0;
    const x0 = local(e)[0];
    drag(e, (ev) => set({ "params.radius": Math.round(Math.min(100, Math.max(0, start + ((x0 - local(ev)[0]) / 50) * 100))) }, "radius"));
  };
  const expandMask = (e) => {
    const start = mask.expansion || 0;
    const x0 = local(e)[0];
    drag(e, (ev) => set({ expansion: Math.round(Math.min(50, Math.max(-50, start + (x0 - local(ev)[0]) / 2))) }, "expansion"));
  };

  // ------------------------------------------------------------- pen path
  const path = mask.path || [];
  const anchors = path.length / 6;
  const addAnchor = (e) => {
    const [u, v] = frameToPoint(mask, w, h, framePoint(e));
    const first = anchors ? screen(pointToFrame(mask, w, h, [path[0], path[1]])) : null;
    const here = local(e);
    if (first && anchors >= 3 && Math.hypot(here[0] - first[0], here[1] - first[1]) < 10) return set({ closed: true }, "closed");
    const index = anchors;
    const next = [...path, u, v, u, v, u, v];
    set({ path: next }, `pen${index}`);
    drag(e, (ev) => {
      const [hu, hv] = frameToPoint(mask, w, h, framePoint(ev));
      const moved = [...next];
      moved[index * 6 + 4] = hu;
      moved[index * 6 + 5] = hv;
      moved[index * 6 + 2] = 2 * u - hu;
      moved[index * 6 + 3] = 2 * v - hv;
      set({ path: moved }, `pen${index}`);
    });
  };
  const moveAnchor = (i) => (e) => {
    const start = [...path];
    const from = frameToPoint(mask, w, h, framePoint(e));
    drag(e, (ev) => {
      const now = frameToPoint(mask, w, h, framePoint(ev));
      const next = [...start];
      for (let o = 0; o < 6; o += 2) {
        next[i * 6 + o] += now[0] - from[0];
        next[i * 6 + o + 1] += now[1] - from[1];
      }
      set({ path: next }, `anchor${i}`);
    });
  };
  const moveHandle = (i, o) => (e) => {
    const start = [...path];
    drag(e, (ev) => {
      const [u, v] = frameToPoint(mask, w, h, framePoint(ev));
      const next = [...start];
      next[i * 6 + o] = u;
      next[i * 6 + o + 1] = v;
      // Keep the opposite handle mirrored unless Alt breaks the tangent.
      if (!ev.altKey) {
        const other = o === 2 ? 4 : 2;
        next[i * 6 + other] = 2 * next[i * 6] - u;
        next[i * 6 + other + 1] = 2 * next[i * 6 + 1] - v;
      }
      set({ path: next }, `handle${i}`);
    });
  };
  const removeAnchor = (i) => {
    const next = [...path];
    next.splice(i * 6, 6);
    set({ path: next, closed: mask.closed && next.length >= 18 }, "remove");
  };

  // ---------------------------------------------------------------- brush
  const radius = ((brush.size / 100) * 0.3 * h) / 2;
  const paint = (e) => {
    const strokes = mask.strokes || [];
    const stroke = { erase: brush.erase, size: (brush.size / 100) * 0.3, pts: [...frameToPoint(mask, w, h, framePoint(e))] };
    const key = `stroke${strokes.length}`;
    set({ strokes: [...strokes, stroke] }, key);
    drag(e, (ev) => {
      setCursor(local(ev));
      const [u, v] = frameToPoint(mask, w, h, framePoint(ev));
      const last = stroke.pts.length - 2;
      if (Math.hypot((u - stroke.pts[last]) * w, (v - stroke.pts[last + 1]) * h) < 2) return;
      stroke.pts.push(Math.round(u * 1e4) / 1e4, Math.round(v * 1e4) / 1e4);
      set({ strokes: [...strokes, { ...stroke, pts: [...stroke.pts] }] }, key);
    });
  };

  const d = DRAWN_MASKS.has(id) ? "" : outlinePath(mask, w, h);
  const centre = [mask.center[0] * w, mask.center[1] * h];
  const groupTransform = `translate(${box.cx} ${box.cy}) rotate(${box.rotation}) scale(${box.flipH ? -1 : 1} ${box.flipV ? -1 : 1}) translate(${-w / 2} ${-h / 2})`;
  const shapeTransform = `translate(${centre[0]} ${centre[1]}) rotate(${mask.rotation || 0})`;
  const sw = id === "linear" ? 0 : (mask.size[0] * w) / 2;
  const sh = id === "linear" || id === "text" ? 0 : id === "filmstrip" ? (mask.size[1] * h) / 2 + ((mask.params?.gap ?? 20) / 200) * h : (mask.size[1] * h) / 2;
  const soft = ((mask.feather || 0) / 100) * h * 0.12;
  const knob = (offset, onDown, icon, title) => {
    const [x, y] = atMask(offset);
    return <div className="clr-knob" style={{ left: x, top: y }} title={title} onPointerDown={onDown}><Icon name={icon} size={16} /></div>;
  };
  const grip = (offset, onDown, cursorName) => {
    const [x, y] = atMask(offset);
    return <div className="clr-grip" style={{ left: x, top: y, cursor: cursorName }} onPointerDown={onDown} />;
  };
  const textWidth = id === "text" ? Math.max(40, h * 0.22 * ((mask.zoom || 100) / 100) * 0.6 * Math.max(...String(mask.text?.content || " ").split("\n").map((l) => l.length), 1)) : 0;
  const textHeight = id === "text" ? h * 0.22 * ((mask.zoom || 100) / 100) * 1.2 * String(mask.text?.content || " ").split("\n").length : 0;
  let halfH = id === "text" ? textHeight / 2 : sh;
  let halfW = id === "text" ? textWidth / 2 : sw;
  // A pen mask's handles sit around the drawn path, not around the whole clip.
  let [ox, oy] = [0, 0];
  if (id === "pen" && anchors) {
    const xs = [];
    const ys = [];
    for (let i = 0; i < anchors; i += 1) {
      xs.push((path[i * 6] - 0.5) * w * mask.size[0]);
      ys.push((path[i * 6 + 1] - 0.5) * h * mask.size[1]);
    }
    ox = (Math.min(...xs) + Math.max(...xs)) / 2;
    oy = (Math.min(...ys) + Math.max(...ys)) / 2;
    halfW = (Math.max(...xs) - Math.min(...xs)) / 2;
    halfH = (Math.max(...ys) - Math.min(...ys)) / 2;
  }

  return (
    <div className="clr-overlay" ref={host} onDoubleClick={(e) => e.stopPropagation()}>
      <svg>
        {id === "brush" && <rect x={rect.left} y={rect.top} width={rect.width} height={rect.height} fill="transparent" className="clr-hit" style={{ cursor: "none" }} onPointerDown={paint} onPointerMove={(e) => setCursor(local(e))} onPointerLeave={() => setCursor(null)} />}
        {id === "pen" && !mask.closed && <rect x={rect.left} y={rect.top} width={rect.width} height={rect.height} fill="transparent" className="clr-hit" style={{ cursor: "crosshair" }} onPointerDown={addAnchor} />}
        <g transform={groupTransform}>
          {d && (
            <g transform={shapeTransform} fill="none">
              <path d={d} stroke="transparent" strokeWidth="14" className="clr-hit" style={{ cursor: "move" }} onPointerDown={moveMask} />
              {!LINE_MASKS.has(id) && <path d={d} fill="transparent" className="clr-hit" style={{ cursor: "move" }} onPointerDown={moveMask} />}
              <path d={d} stroke="#fff" strokeWidth="1" pointerEvents="none" />
              {soft > 1 && !LINE_MASKS.has(id) && <path d={d} stroke="#fff" strokeWidth="1" strokeDasharray="1 8" pointerEvents="none" transform={`scale(${1 + soft / Math.max(8, sw)} ${1 + soft / Math.max(8, sh)})`} vectorEffect="non-scaling-stroke" />}
              {soft > 1 && LINE_MASKS.has(id) && [-soft, soft].map((o) => <path key={o} d={d} stroke="#fff" strokeDasharray="1 8" transform={`translate(0 ${o})`} pointerEvents="none" />)}
            </g>
          )}
          {id === "text" && (
            <g transform={shapeTransform}>
              <rect x={-textWidth / 2} y={-textHeight / 2} width={textWidth} height={textHeight} fill="transparent" stroke="#fff" className="clr-hit" style={{ cursor: "move" }} onPointerDown={moveMask} />
            </g>
          )}
        </g>
        {id === "pen" && anchors > 0 && (() => {
          const screenPath = [];
          for (let i = 0; i < path.length; i += 2) screenPath.push(...screen(pointToFrame(mask, w, h, [path[i], path[i + 1]])));
          return (
            <g>
              <path d={penPathData(screenPath, 1, 1, mask.closed)} fill="none" stroke="#fff" strokeWidth="1" pointerEvents="none" />
              {Array.from({ length: anchors }, (_, i) => {
                const [x, y, ix, iy, ox, oy] = screenPath.slice(i * 6, i * 6 + 6);
                return (
                  <g key={i}>
                    {[[ix, iy, 2], [ox, oy, 4]].map(([hx, hy, o]) => Math.hypot(hx - x, hy - y) > 3 && (
                      <g key={o}>
                        <line x1={x} y1={y} x2={hx} y2={hy} stroke="rgba(255,255,255,.6)" pointerEvents="none" />
                        <circle cx={hx} cy={hy} r="4" fill="#fff" className="clr-hit" onPointerDown={moveHandle(i, o)} />
                      </g>
                    ))}
                    <rect x={x - 4} y={y - 4} width="8" height="8" fill={i === 0 && !mask.closed ? "var(--accent)" : "#fff"} stroke="#1B1B1C" className="clr-hit" style={{ cursor: "pointer" }}
                      onPointerDown={(e) => (i === 0 && !mask.closed ? addAnchor(e) : moveAnchor(i)(e))} onDoubleClick={() => removeAnchor(i)} />
                  </g>
                );
              })}
            </g>
          );
        })()}
        {id === "brush" && cursor && <circle cx={cursor[0]} cy={cursor[1]} r={Math.max(2, radius)} fill="none" stroke="#fff" pointerEvents="none" />}
      </svg>
      {id !== "brush" && (id !== "pen" || mask.closed) && (
        <>
          {knob([ox, oy + halfH + 36], rotateMask, "rotate", "Rotate")}
          {knob([ox, oy - halfH - 22 - (mask.feather || 0) / 2], featherMask, "feather", "Feather")}
          {id === "rectangle" && knob([-halfW - 16 - (mask.params?.radius || 0) / 2, -halfH - 16], roundMask, "round", "Round corners")}
          {id === "pen" && knob([ox - halfW - 22, oy], expandMask, "expand", "Expansion")}
          {!DRAWN_MASKS.has(id) && id !== "linear" && (
            <>
              {!LINE_MASKS.has(id) && grip([halfW, 0], sizeMask(true, false), "ew-resize")}
              {grip([0, halfH], sizeMask(false, true), "ns-resize")}
              {!LINE_MASKS.has(id) && grip([halfW, halfH], sizeMask(true, true), "nwse-resize")}
            </>
          )}
          {id === "text" && grip([halfW, halfH], sizeMask(true, true), "nwse-resize")}
        </>
      )}
      {angle != null && <div className="clr-pill" style={{ top: 12 }}>{angle}°</div>}
    </div>
  );
}
