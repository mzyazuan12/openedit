// "Transform": scale, position, rotation and alignment, for one clip or for
// every selected clip at once.

import { useState } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { patchSegment, writeSegment, resetSegment, toggleKeys } from "../color/model.js";
import { useValue } from "../color/edit.js";
import { Group, Row, Slider, Switch, ValueBox, Keyframes } from "../color/ui.jsx";
import { boxFor } from "../player/Overlays.jsx";

const DEFAULTS = { "transform.x": 0, "transform.y": 0, "transform.scale": 1, "transform.rotation": 0 };
const RESET = { ...DEFAULTS, "transform.scaleX": 1, "transform.scaleY": 1 };
const PATHS = Object.keys(DEFAULTS);

// Applies `fn(segment, localTime)` to every id as one undo step.
export function editMany(ids, fn, { mergeKey = null, label = "Edit clips" } = {}) {
  const s = useEditor.getState();
  let project = s.project;
  for (const id of ids) {
    const segment = findSegment(project, id)?.segment;
    if (!segment) continue;
    const local = Math.min(segment.duration, Math.max(0, s.time - segment.start));
    project = patchSegment(project, id, (now) => fn(now, local));
  }
  s.commit(project, { mergeKey: mergeKey && `many:${ids.join()}:${mergeKey}`, label });
}

// The clip's visible box in canvas pixels, measured inside its own time range.
function canvasBox(project, id, time) {
  const segment = findSegment(project, id)?.segment;
  if (!segment) return null;
  const { width, height } = project.canvas;
  const at = Math.min(segment.start + segment.duration - 1, Math.max(segment.start, time));
  const box = boxFor(project, id, at, { left: 0, top: 0, width, height })?.box;
  if (!box) return null;
  const turn = ((box.rotation || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(turn));
  const sin = Math.abs(Math.sin(turn));
  return { cx: box.cx, cy: box.cy, w: box.width * cos + box.height * sin, h: box.width * sin + box.height * cos };
}

export function alignClips(ids, axis, side) {
  const { project, time } = useEditor.getState();
  const extent = axis === "x" ? project.canvas.width : project.canvas.height;
  const moves = new Map();
  for (const id of ids) {
    const box = canvasBox(project, id, time);
    if (!box) continue;
    const size = axis === "x" ? box.w : box.h;
    const target = side < 0 ? size / 2 : side > 0 ? extent - size / 2 : extent / 2;
    moves.set(id, target - (axis === "x" ? box.cx : box.cy));
  }
  shift(moves, axis, extent, "Align");
}

// Equal gaps between three or more clips, the outer two staying put.
export function distributeClips(ids, axis) {
  const { project, time } = useEditor.getState();
  const extent = axis === "x" ? project.canvas.width : project.canvas.height;
  const list = ids
    .map((id) => ({ id, box: canvasBox(project, id, time) }))
    .filter((item) => item.box)
    .map(({ id, box }) => ({ id, at: axis === "x" ? box.cx : box.cy }))
    .sort((a, b) => a.at - b.at);
  if (list.length < 3) return;
  const gap = (list.at(-1).at - list[0].at) / (list.length - 1);
  shift(new Map(list.map((item, i) => [item.id, list[0].at + gap * i - item.at])), axis, extent, "Distribute");
}

function shift(moves, axis, extent, label) {
  if (!moves.size) return;
  const path = `transform.${axis}`;
  editMany([...moves.keys()], (segment, local) => {
    const delta = (moves.get(segment.id) * 2) / extent;
    // Keyframed movement keeps its shape and moves as a whole.
    if (segment.keyframes?.[path]?.length) {
      return { ...segment, keyframes: { ...segment.keyframes, [path]: segment.keyframes[path].map((k) => ({ ...k, v: k.v + delta })) } };
    }
    return writeSegment(segment, { [path]: (segment.transform?.[axis] || 0) + delta }, local);
  }, { label });
}

const BAR = [
  ["Align left", "x", -1, "M3 2v12M6 4h8v3H6zM6 9h5v3H6z"],
  ["Align center", "x", 0, "M8 2v12M3 4h10v3H3zM5 9h6v3H5z"],
  ["Align right", "x", 1, "M13 2v12M2 4h8v3H2zM5 9h5v3H5z"],
  ["Align top", "y", -1, "M2 3h12M4 6h3v8H4zM9 6h3v5H9z"],
  ["Align middle", "y", 0, "M2 8h12M4 3h3v10H4zM9 5h3v6H9z"],
  ["Align bottom", "y", 1, "M2 13h12M4 2h3v8H4zM9 5h3v5H9z"],
];

function BarButton({ title, d, onClick, disabled }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2"><path d={d} /></svg>
    </button>
  );
}

export function RotationDial({ value, onChange }) {
  const turn = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const degrees = (Math.atan2(event.clientX - box.left - box.width / 2, box.top + box.height / 2 - event.clientY) * 180) / Math.PI;
    onChange(event.shiftKey ? Math.round(degrees / 15) * 15 : Math.round(degrees * 2) / 2);
  };
  return (
    <span className="clr-dial" title="Rotate"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); turn(e); }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && turn(e)}>
      <i style={{ transform: `rotate(${value}deg)` }} />
    </span>
  );
}

// `ids` are the clips to change; `segment` is the one whose values are shown.
export function TransformGroup({ segment, ids = [segment.id] }) {
  const { width, height } = useEditor((s) => s.project.canvas);
  const t = segment.transform || {};
  const [uniform, setUniform] = useState((t.scaleX ?? 1) === (t.scaleY ?? 1));
  const scale = useValue(segment, "transform.scale", 1);
  const x = useValue(segment, "transform.x", 0);
  const y = useValue(segment, "transform.y", 0);
  const rotation = useValue(segment, "transform.rotation", 0);
  const set = (path, value) => editMany(ids, (now, local) => writeSegment(now, { [path]: value }, local), { mergeKey: path, label: "Transform" });
  const single = ids.length === 1;
  const keys = (paths) => (single ? { segment, paths, defaults: Object.fromEntries(paths.map((p) => [p, DEFAULTS[p]])) } : undefined);
  const position = [["X", x, width, 1, "transform.x"], ["Y", y, height, -1, "transform.y"]];
  return (
    <Group title="Transform" keyframes={keys(PATHS)} onReset={() => editMany(ids, (now) => resetSegment(now, RESET), { label: "Reset" })}>
      <div className="clr-stack">
        {uniform ? (
          <Slider label="Scale" min={1} max={500} def={100} value={Math.round(scale * 100)} onChange={(v) => set("transform.scale", v / 100)} keyframes={keys(["transform.scale"])} />
        ) : (
          [["scaleX", "Scale width"], ["scaleY", "Scale height"]].map(([key, label]) => (
            <Slider key={key} label={label} min={1} max={500} def={100} value={Math.round(scale * (t[key] ?? 1) * 100)} onChange={(v) => set(`transform.${key}`, v / 100 / (scale || 1))} />
          ))
        )}
      </div>
      <div className="clr-row ins-spread">
        <span>Uniform scale</span>
        <Switch label="Uniform scale" on={uniform} onChange={(on) => { setUniform(on); if (on) editMany(ids, (now) => resetSegment(now, { "transform.scaleX": 1, "transform.scaleY": 1 }), { label: "Uniform scale" }); }} />
      </div>
      <Row label="Position" keyframes={keys(["transform.x", "transform.y"])}>
        {position.map(([axis, value, extent, sign, path]) => (
          <span key={axis} className="ins-axis">
            <em>{axis}</em>
            <ValueBox title={`Position ${axis}`} width={90} min={-9999} max={9999} value={Math.round((value * sign * extent) / 2) || 0} onChange={(px) => set(path, (px * sign * 2) / extent)} />
          </span>
        ))}
      </Row>
      <Row label="Rotate" keyframes={keys(["transform.rotation"])}>
        <ValueBox title="Rotation in degrees" width={86} min={-9999} max={9999} step={0.5} value={rotation} onChange={(v) => set("transform.rotation", v)} />
        <RotationDial value={rotation} onChange={(v) => set("transform.rotation", v)} />
      </Row>
      <div className="ins-align">
        {BAR.map(([title, axis, side, d]) => <BarButton key={title} title={title} d={d} onClick={() => alignClips(ids, axis, side)} />)}
        <i />
        <BarButton title="Distribute horizontally" d="M2 2v12M14 2v12M6 5h4v6H6z" disabled={ids.length < 3} onClick={() => distributeClips(ids, "x")} />
        <BarButton title="Distribute vertically" d="M2 2h12M2 14h12M5 6h6v4H5z" disabled={ids.length < 3} onClick={() => distributeClips(ids, "y")} />
      </div>
    </Group>
  );
}
