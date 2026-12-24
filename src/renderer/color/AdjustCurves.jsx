// Adjust > Curves: All (luma), Red, Green and Blue Bezier curves.

import { useEffect, useRef, useState } from "react";
import { curveAnchors, curveFromAnchors, evaluateCurve, hslOfHex, MAX_ANCHORS, IDENTITY_CURVE } from "../../engine/effects/color/_math.js";
import { Group, IconButton } from "./ui.jsx";
import { write, reset } from "./edit.js";
import { useOverlay, startEyedropper, stopEyedropper } from "./overlayStore.js";

const CHANNELS = [["all", "All", "#FAFAFA"], ["red", "Red", "#E64444"], ["green", "Green", "#45E644"], ["blue", "Blue", "#4595E6"]];

export function AdjustCurves({ segment }) {
  useEffect(() => () => stopEyedropper(), [segment.id]);
  const on = !segment.adjust?.off?.curves;
  return (
    <div className="clr-content">
      <Group title="All" checked={on} collapsible={false} onCheck={(v) => write(segment.id, { "adjust.off.curves": !v })} onReset={() => reset(segment.id, { "adjust.curves": {}, "adjust.off.curves": false })}>
        {CHANNELS.map(([id, label, color]) => <Curve key={id} segment={segment} channel={id} label={label} color={color} off={!on} />)}
      </Group>
    </div>
  );
}

function Curve({ segment, channel, label, color, off }) {
  const points = segment.adjust?.curves?.[channel];
  const anchors = curveAnchors(points);
  const graph = useRef(null);
  const [tip, setTip] = useState(null);
  const picking = useOverlay((s) => Boolean(s.eyedropper));
  const save = (list, key) => write(segment.id, { [`adjust.curves.${channel}`]: list.length ? curveFromAnchors(list) : [...IDENTITY_CURVE] }, `curve-${channel}-${key}`);

  const at = (event) => {
    const box = graph.current.getBoundingClientRect();
    return [(event.clientX - box.left) / box.width, 1 - (event.clientY - box.top) / box.height];
  };
  const down = (event) => {
    event.preventDefault();
    const [x, y] = at(event);
    const box = graph.current.getBoundingClientRect();
    let list = anchors.map((a) => [...a]);
    let index = list.findIndex(([ax, ay]) => Math.hypot((ax - x) * box.width, (ay - y) * box.height) < 10);
    if (index < 0) {
      if (list.length >= MAX_ANCHORS) return;
      index = list.findIndex(([ax]) => ax > x);
      if (index < 0) index = list.length;
      list.splice(index, 0, [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]);
      save(list, `p${index}`);
    }
    const node = event.currentTarget;
    node.setPointerCapture(event.pointerId);
    let removed = false;
    const move = (e) => {
      const [mx, my] = at(e);
      const inner = index > 0 && index < list.length - (removed ? 0 : 1);
      // Dragging a middle point well outside the graph removes it.
      if (inner && !removed && (my > 1.2 || my < -0.2)) {
        removed = true;
        save(list.filter((_, i) => i !== index), `p${index}`);
        setTip(null);
        return;
      }
      if (removed) return;
      const lo = index > 0 ? list[index - 1][0] + 0.01 : 0;
      const hi = index < list.length - 1 ? list[index + 1][0] - 0.01 : 1;
      list[index] = [Math.min(hi, Math.max(lo, mx)), Math.min(1, Math.max(0, my))];
      setTip(list[index]);
      save(list, `p${index}`);
    };
    const up = () => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      setTip(null);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
  };
  const remove = (index) => {
    if (index <= 0 || index >= anchors.length - 1) return;
    save(anchors.filter((_, i) => i !== index), "remove");
  };
  const pickPoint = () => {
    if (picking) return stopEyedropper();
    return startEyedropper(segment.id, (hex) => {
      const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const x = channel === "red" ? rgb[0] : channel === "green" ? rgb[1] : channel === "blue" ? rgb[2] : 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      if (anchors.length >= MAX_ANCHORS || anchors.some(([ax]) => Math.abs(ax - x) < 0.02)) return;
      save([...anchors, [x, evaluateCurve(points, x)]], "pick");
    });
  };
  const line = Array.from({ length: 97 }, (_, i) => `${(i / 96) * 100},${(1 - evaluateCurve(points, i / 96)) * 100}`).join(" ");

  return (
    <div className="clr-curve">
      <div className="clr-curve-h">
        <span className="clr-dot" style={{ background: color }} />
        {label}
        <span className="clr-grow" />
        <IconButton icon="eyedropper" title="Pick a point from the picture" on={picking} onClick={pickPoint} />
        <IconButton icon="reset" title="Reset" onClick={() => reset(segment.id, { [`adjust.curves.${channel}`]: [...IDENTITY_CURVE] })} />
      </div>
      <div className={`clr-graph ${off ? "off" : ""}`} ref={graph} onPointerDown={down}
        onDoubleClick={(e) => {
          const [x, y] = at(e);
          const box = graph.current.getBoundingClientRect();
          remove(anchors.findIndex(([ax, ay]) => Math.hypot((ax - x) * box.width, (ay - y) * box.height) < 10));
        }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          {[25, 50, 75].map((v) => (
            <g key={v} stroke="rgba(255,255,255,.08)" vectorEffect="non-scaling-stroke">
              <line x1={v} y1="0" x2={v} y2="100" vectorEffect="non-scaling-stroke" />
              <line x1="0" y1={v} x2="100" y2={v} vectorEffect="non-scaling-stroke" />
            </g>
          ))}
          <polyline points={line} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          {anchors.map(([x, y], i) => <path key={i} d={`M ${x * 100} ${(1 - y) * 100} l 0.001 0`} stroke={color} strokeWidth="8" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
        </svg>
        {tip && <div className="clr-tip" style={{ left: `${tip[0] * 100}%`, top: `${(1 - tip[1]) * 100}%` }}>{Math.round(tip[0] * 255)}, {Math.round(tip[1] * 255)}</div>}
      </div>
    </div>
  );
}
