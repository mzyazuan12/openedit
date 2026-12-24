// The inspector's Speed > Curve tab: preset grid and the point editor.
// Usage: <SpeedCurvePanel segment={segment} />

import { useRef, useState } from "react";
import { useEditor } from "../store.js";
import * as ops from "../../engine/ops.js";
import { curveSpeedAt } from "../../engine/resolve.js";
import { US } from "../../engine/project.js";
import { SPEED_PRESETS, CUSTOM_CURVE, presetOf } from "./speedPresets.js";
import { TIcon } from "./icons.jsx";
import { dragPointer } from "./geometry.js";
import "./speed.css";

const MIN_SPEED = 0.1;
const MAX_SPEED = 10;
const PLOT_HEIGHT = 144;
const WIDTH = 300; // viewBox units across the plot

// Log axis: 10x at the top, 1x in the middle, 0.1x at the bottom.
const toY = (v) => (1 - (Math.log10(Math.max(MIN_SPEED, Math.min(MAX_SPEED, v))) + 1) / 2) * PLOT_HEIGHT;
const toSpeed = (y) => 10 ** ((1 - y / PLOT_HEIGHT) * 2 - 1);

function apply(segmentId, curve, { base = null, mergeKey = null } = {}) {
  const state = useEditor.getState();
  const next = ops.setSpeedCurve(base || state.project, segmentId, curve);
  if (curve && next === (base || state.project)) return state.showToast("Clip is too short. Should be at least 0.1s after speed ramping.");
  state.commit(next, { label: "Curve speed", mergeKey, base });
}

function Glyph({ points }) {
  if (!points) {
    return <svg viewBox="0 0 62 62"><circle cx="31" cy="31" r="11" /><path d="M23.500 38.500l15-15" /></svg>;
  }
  const d = points.map((p, i) => `${i ? "L" : "M"}${8 + p.t * 46} ${31 - Math.log10(p.v) * 22}`).join(" ");
  return <svg viewBox="0 0 62 62"><path d={d} /></svg>;
}

export function SpeedCurvePanel({ segment }) {
  const curve = segment.speedCurve;
  const active = presetOf(curve);
  const tiles = [
    { id: "none", name: "None", points: null, pick: () => curve && apply(segment.id, null) },
    { id: "custom", name: "Custom", points: CUSTOM_CURVE, pick: () => active !== "custom" && apply(segment.id, CUSTOM_CURVE) },
    ...SPEED_PRESETS.map((p) => ({ ...p, pick: () => apply(segment.id, p.points) })),
  ];
  return (
    <div className="tl-speed">
      <div className="tl-speed-grid">
        {tiles.map((tile) => (
          <button key={tile.id} className={`tl-speed-cell ${active === tile.id ? "on" : ""}`} onClick={tile.pick}>
            <span className="tl-speed-tile"><Glyph points={tile.points} /></span>
            <span className="tl-speed-caption">{tile.name}</span>
          </button>
        ))}
      </div>
      {curve && <CurveEditor segment={segment} />}
    </div>
  );
}

export function CurveEditor({ segment }) {
  const curve = segment.speedCurve;
  const time = useEditor((s) => s.time);
  const [picked, setPicked] = useState(null);
  const plot = useRef(null);
  if (!curve) return null;

  const span = segment.duration * (segment.speed || 1);
  const x = (time - segment.start) / segment.duration;
  const inside = x > 0 && x < 1;
  const preset = SPEED_PRESETS.find((p) => p.id === presetOf(curve));
  const removable = picked != null && picked > 0 && picked < curve.length - 1;

  const widestGap = () => {
    let best = 0.5;
    let size = 0;
    for (let i = 0; i < curve.length - 1; i += 1) {
      const gap = curve[i + 1].t - curve[i].t;
      if (gap > size) {
        size = gap;
        best = curve[i].t + gap / 2;
      }
    }
    return best;
  };
  const addAt = (t, v = curveSpeedAt(curve, t)) => {
    if (curve.some((p) => Math.abs(p.t - t) < 0.03)) return useEditor.getState().showToast("Spacing is too short to add speed control point");
    const next = [...curve, { t, v }].sort((a, b) => a.t - b.t);
    apply(segment.id, next);
    setPicked(next.findIndex((p) => p.t === t));
  };
  const remove = () => {
    if (!removable) return;
    apply(segment.id, curve.filter((_, i) => i !== picked));
    setPicked(null);
  };

  const drag = (index) => (event) => {
    event.preventDefault();
    event.stopPropagation();
    setPicked(index);
    const base = useEditor.getState().project;
    const end = index === 0 || index === curve.length - 1;
    const move = (e) => {
      const box = plot.current.getBoundingClientRect();
      const v = Math.round(toSpeed(Math.max(0, Math.min(PLOT_HEIGHT, e.clientY - box.top))) * 100) / 100;
      let t = curve[index].t;
      if (!end) t = Math.max(curve[index - 1].t + 0.02, Math.min(curve[index + 1].t - 0.02, (e.clientX - box.left) / box.width));
      apply(segment.id, curve.map((p, i) => (i === index ? { t, v } : p)), { base, mergeKey: `curve:${segment.id}:${index}` });
    };
    dragPointer(move);
  };

  const line = curve.map((p, i) => `${i ? "L" : "M"}${p.t * WIDTH} ${toY(p.v)}`).join(" ");

  return (
    <div className="tl-curve-card">
      <div className="tl-curve-head">
        <span>Duration</span>
        <span>{(span / US).toFixed(1)}s</span>
        <span className="tl-curve-arrow" />
        <span>{(segment.duration / US).toFixed(1)}s</span>
      </div>
      <div className="tl-curve-plot" ref={plot} onDoubleClick={(e) => {
        const box = plot.current.getBoundingClientRect();
        addAt((e.clientX - box.left) / box.width, Math.round(toSpeed(e.clientY - box.top) * 100) / 100);
      }}>
        <span className="tl-curve-axis" style={{ top: 2 }}>10x</span>
        <span className="tl-curve-axis" style={{ top: PLOT_HEIGHT / 2 - 14 }}>1x</span>
        <span className="tl-curve-axis" style={{ top: PLOT_HEIGHT - 16 }}>0.1x</span>
        <svg viewBox={`0 0 ${WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none">
          <line className="edge" x1="0" y1="0.5" x2={WIDTH} y2="0.5" />
          <line className="edge" x1="0" y1={PLOT_HEIGHT - 0.5} x2={WIDTH} y2={PLOT_HEIGHT - 0.5} />
          <line className="quarter" x1="0" y1={PLOT_HEIGHT / 4} x2={WIDTH} y2={PLOT_HEIGHT / 4} />
          <line className="middle" x1="0" y1={PLOT_HEIGHT / 2} x2={WIDTH} y2={PLOT_HEIGHT / 2} />
          <line className="quarter" x1="0" y1={(PLOT_HEIGHT * 3) / 4} x2={WIDTH} y2={(PLOT_HEIGHT * 3) / 4} />
          <path d={line} />
          {inside && <line className="now" x1={x * WIDTH} y1="0" x2={x * WIDTH} y2={PLOT_HEIGHT} />}
        </svg>
        {curve.map((p, i) => (
          <span key={i} className={`tl-curve-point ${picked === i ? "on" : ""}`} style={{ left: `${p.t * 100}%`, top: toY(p.v) }} title={`${p.v.toFixed(1)}x`} onPointerDown={drag(i)} />
        ))}
      </div>
      <div className="tl-curve-foot">
        <button className="tl-curve-reset" onClick={() => { apply(segment.id, preset ? preset.points : CUSTOM_CURVE); setPicked(null); }}>Reset</button>
        <button className="tl-curve-icon" title={removable ? "Delete speed point" : "Add speed point"} onClick={() => (removable ? remove() : addAt(inside ? x : widestGap()))}>
          <TIcon name={removable ? "minus" : "plus"} size={14} />
        </button>
      </div>
    </div>
  );
}
