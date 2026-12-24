// What is drawn over the picture: the transform box of the selected clip, its
// snap guides and in-place text editor, and the social-media safe areas.

import { useState } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { applyKeyframes } from "../../engine/keyframes.js";
import { renderText } from "../../engine/text.js";
import * as ops from "../../engine/ops.js";
import { CloseIcon, RotateIcon } from "./icons.jsx";
import { clipBox, fittedSize, snapAngle, snapMove, transformPatch } from "./geometry.js";

// Size in project pixels at scale 1 (and, for text, where the visible box sits
// inside its picture), or null for clips without a picture.
export function naturalSize(project, segment, track, local) {
  const material = project.materials[segment.materialId];
  if (!material || !segment.transform || track.kind === "audio") return null;
  const { width, height } = project.canvas;
  if (material.kind === "video" || material.kind === "image" || material.kind === "compound") return fittedSize(material, segment, project.canvas);
  if (material.kind !== "text" && material.kind !== "sticker") return null;
  try {
    const r = renderText({ material, segment: applyKeyframes(segment, local), local, progress: 0.5 }, 1, { canvasWidth: width, canvasHeight: height });
    const c = r?.content;
    return c ? [c.width, c.height, c.x, c.y] : r ? [r.width, r.height] : [200, 80];
  } catch {
    return [200, 80];
  }
}

// The segment's box at `time`, or null when it is not on screen.
export function boxFor(project, segmentId, time, rect) {
  const found = findSegment(project, segmentId);
  if (!found) return null;
  const { segment, track } = found;
  if (track.hidden || time < segment.start || time >= segment.start + segment.duration) return null;
  const local = time - segment.start;
  const natural = naturalSize(project, segment, track, local);
  if (!natural) return null;
  return { ...found, local, box: clipBox(segment, natural, project.canvas, rect, local), material: project.materials[segment.materialId] };
}

function follow(onMove, onUp) {
  const up = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", up);
    onUp?.();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", up);
}

// Starts moving a clip from a pointer-down anywhere (the box, or the picture
// that was just clicked). `onGuides` receives the snap lines.
export function dragMove(event, segmentId, rect, onGuides) {
  const { project, time } = useEditor.getState();
  const found = boxFor(project, segmentId, time, rect);
  if (!found || found.track.locked) return;
  const { box } = found;
  const x0 = event.clientX;
  const y0 = event.clientY;
  let moved = false;
  follow((e) => {
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    if (!moved && Math.hypot(dx, dy) < 3) return;
    moved = true;
    const snap = snapMove({ ...box, cx: box.cx + dx, cy: box.cy + dy }, rect);
    onGuides({ x: snap.guideX, y: snap.guideY });
    const x = (snap.cx - (box.ox || 0) - rect.left - rect.width / 2) / (rect.width / 2);
    const y = (snap.cy - (box.oy || 0) - rect.top - rect.height / 2) / (rect.height / 2);
    const state = useEditor.getState();
    const now = findSegment(state.project, segmentId)?.segment;
    if (now) state.update(segmentId, transformPatch(now, { x, y }, time - now.start), "transform-move");
  }, () => onGuides(null));
}

export function TransformBox({ rect, segmentId, onGuides }) {
  const project = useEditor((s) => s.project);
  const time = useEditor((s) => s.time);
  const [angle, setAngle] = useState(null);
  const [editing, setEditing] = useState(false);
  const found = boxFor(project, segmentId, time, rect);
  if (!found) return null;
  const { box, segment, material, track, local } = found;
  const isText = material.kind === "text";
  const textLike = isText || material.kind === "sticker";
  const tiny = box.width < 20 || box.height < 20;

  const host = (event) => event.currentTarget.closest(".player").getBoundingClientRect();
  const patch = (values, key) => {
    const state = useEditor.getState();
    const now = findSegment(state.project, segmentId)?.segment;
    if (now) state.update(segmentId, transformPatch(now, values, time - now.start), key);
  };
  const begin = (event) => {
    event.preventDefault();
    event.stopPropagation();
    return !track.locked && event.button === 0;
  };

  const move = (event) => {
    if (begin(event)) dragMove(event, segmentId, rect, onGuides);
  };
  const scale = (event) => {
    if (!begin(event)) return;
    const outer = host(event);
    const centre = [outer.left + box.cx, outer.top + box.cy];
    const d0 = Math.hypot(event.clientX - centre[0], event.clientY - centre[1]) || 1;
    const s0 = applyKeyframes(segment, local).transform.scale ?? 1;
    follow((e) => {
      const d = Math.hypot(e.clientX - centre[0], e.clientY - centre[1]);
      patch({ scale: Math.max(0.01, Math.min(20, (s0 * d) / d0)) }, "transform-scale");
    });
  };
  const rotate = (event) => {
    if (!begin(event)) return;
    const outer = host(event);
    const centre = [outer.left + box.cx, outer.top + box.cy];
    const at = (e) => (Math.atan2(e.clientY - centre[1], e.clientX - centre[0]) * 180) / Math.PI;
    const from = at(event);
    const r0 = box.rotation;
    setAngle(r0);
    follow((e) => {
      const next = snapAngle(r0 + at(e) - from);
      setAngle(next);
      patch({ rotation: next }, "transform-rotate");
    }, () => setAngle(null));
  };
  // The side bars change where text wraps.
  const wrap = (side) => (event) => {
    if (!begin(event)) return;
    const outer = host(event);
    const a = (box.rotation * Math.PI) / 180;
    const along = (e) => side * ((e.clientX - outer.left - box.cx) * Math.cos(a) + (e.clientY - outer.top - box.cy) * Math.sin(a));
    const d0 = along(event);
    const style = { ...material.style, ...segment.style };
    const perPixel = 1 / ((rect.width / project.canvas.width) * (applyKeyframes(segment, local).transform.scale ?? 1) * project.canvas.width);
    const current = Math.min(box.width * perPixel, style.box?.w || style.maxWidth || 0.9);
    follow((e) => {
      const next = Math.round(Math.max(0.08, Math.min(1.5, current + 2 * (along(e) - d0) * perPixel)) * 1000) / 1000;
      useEditor.getState().update(segmentId, { style: style.box?.w ? { box: { ...style.box, w: next } } : { maxWidth: next } }, "wrap");
    });
  };
  const remove = (event) => {
    if (!begin(event)) return;
    const state = useEditor.getState();
    state.commit(ops.deleteSegments(state.project, [segmentId]), { label: "Delete", select: [] });
  };

  const style = { left: box.cx - box.width / 2, top: box.cy - box.height / 2, width: box.width, height: box.height, transform: `rotate(${box.rotation}deg)` };
  const corners = [["nw", 0, 0], ["ne", 1, 0], ["sw", 0, 1], ["se", 1, 1]];

  return (
    <div className="ply-layer">
      <div className="ply-box" style={style} onPointerDown={move} onDoubleClick={(e) => { e.stopPropagation(); if (isText && !track.locked) setEditing(true); }}>
        {!tiny && corners.map(([id, x, y]) =>
          textLike && id === "nw" ? (
            <button key={id} className="ply-del" title="Delete" style={{ left: 0, top: 0 }} onPointerDown={remove}><CloseIcon size={10} /></button>
          ) : (
            <span key={id} className={`ply-dot ply-${id}`} style={{ left: `${x * 100}%`, top: `${y * 100}%` }} onPointerDown={scale} />
          ),
        )}
        {isText && box.width > 12 && box.height > 12 && [-1, 1].map((side) => (
          <span key={side} className="ply-side" style={{ left: side < 0 ? 0 : "100%" }} onPointerDown={wrap(side)} />
        ))}
        <button className="ply-rot" title="Rotate" onPointerDown={rotate}><RotateIcon size={11} /></button>
      </div>
      {angle != null && <div className="ply-angle">{Math.round(angle)}°</div>}
      {editing && <TextEditor segment={segment} material={material} box={box} onDone={() => setEditing(false)} />}
    </div>
  );
}

// In-place editing: the text goes wherever it already lives (the clip's own
// text, or the shared material's).
function TextEditor({ segment, material, box, onDone }) {
  const [value, setValue] = useState(segment.text ?? material.text ?? "");
  const commit = () => {
    const state = useEditor.getState();
    if (value !== (segment.text ?? material.text ?? "")) {
      if (segment.text != null) state.update(segment.id, { text: value }, "text");
      else state.updateMaterial(material.id, { text: value }, "text");
    }
    onDone();
  };
  return (
    <textarea
      className="ply-edit"
      autoFocus
      value={value}
      aria-label="Edit text"
      style={{ left: box.cx - Math.max(120, box.width) / 2, top: box.cy - Math.max(40, box.height) / 2, width: Math.max(120, box.width), height: Math.max(40, box.height) }}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.target.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") commit();
      }}
    />
  );
}

// Social-media preview: shades where each app draws its own buttons and captions.
const SAFE = {
  tiktok: { top: 0.13, bottom: 0.2, right: 0.17, left: 0.05 },
  reels: { top: 0.12, bottom: 0.22, right: 0.15, left: 0.05 },
  shorts: { top: 0.1, bottom: 0.25, right: 0.18, left: 0.05 },
};

export function SafeArea({ rect, kind }) {
  const style = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  if (kind === "title") {
    return (
      <div className="ply-safe" style={style}>
        {[5, 10].map((inset) => <div key={inset} className="ply-frameline" style={{ inset: `${inset}%` }} />)}
      </div>
    );
  }
  const m = SAFE[kind];
  if (!m) return null;
  const pc = (v) => `${v * 100}%`;
  return (
    <div className="ply-safe" style={style}>
      <div className="ply-shade" style={{ left: 0, right: 0, top: 0, height: pc(m.top) }} />
      <div className="ply-shade" style={{ left: 0, right: 0, bottom: 0, height: pc(m.bottom) }} />
      <div className="ply-shade" style={{ right: 0, top: pc(m.top), bottom: pc(m.bottom), width: pc(m.right) }} />
      <div className="ply-frameline dashed" style={{ left: pc(m.left), right: pc(m.right), top: pc(m.top), bottom: pc(m.bottom) }} />
    </div>
  );
}
