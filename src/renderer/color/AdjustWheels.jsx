// Adjust > Color wheel: Primary (Lift, Gamma, Gain, Offset) and Log
// (Shadows, Midtones, Highlights, Offset) wheels.

import { useState } from "react";
import { PRIMARY_WHEELS, LOG_WHEELS, puckToRgb, rgbToPuck, hasLog, hasPrimary } from "../../engine/effects/color/_math.js";
import { Group, Slider, Combo, IconButton, ValueBox } from "./ui.jsx";
import { write, reset, useValue } from "./edit.js";

const CX = 68;
const CY = 64;
const DISC = 42;
const ARC = 61;
const SPREAD = 55; // degrees either side of horizontal

export function AdjustWheels({ segment }) {
  const wheels = segment.adjust?.wheels;
  const [mode, setMode] = useState(hasLog(wheels) && !hasPrimary(wheels) ? "log" : "primary");
  const intensity = useValue(segment, "adjust.wheels.intensity", 100);
  const on = !segment.adjust?.off?.wheels;
  const list = mode === "log" ? LOG_WHEELS : PRIMARY_WHEELS;
  return (
    <div className="clr-content">
      <Group title="Color wheel" checked={on} collapsible={false} onCheck={(v) => write(segment.id, { "adjust.off.wheels": !v })} onReset={() => reset(segment.id, { "adjust.wheels": {}, "adjust.off.wheels": false })}>
        <Combo label="Wheel type" value={mode} onChange={setMode} options={[{ value: "primary", label: "Primary" }, { value: "log", label: "Log" }]} />
        <Slider label="Intensity" def={100} value={intensity} onChange={(v) => write(segment.id, { "adjust.wheels.intensity": v })} />
        <div className="clr-wheels">
          {list.map(([id, label]) => <Wheel key={`${mode}.${id}`} segment={segment} path={`adjust.wheels.${mode}.${id}`} label={label} />)}
        </div>
      </Group>
    </div>
  );
}

const polar = (degrees, radius) => [CX + Math.cos((degrees * Math.PI) / 180) * radius, CY - Math.sin((degrees * Math.PI) / 180) * radius];
const arc = (from, to) => `M ${polar(from, ARC).join(" ")} A ${ARC} ${ARC} 0 0 ${to > from ? 0 : 1} ${polar(to, ARC).join(" ")}`;

function drag(event, apply) {
  const node = event.currentTarget.ownerSVGElement;
  const target = event.currentTarget;
  target.setPointerCapture(event.pointerId);
  const at = (e) => {
    const box = node.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * 136 - CX, CY - ((e.clientY - box.top) / box.height) * 128];
  };
  apply(at(event));
  const move = (e) => apply(at(e));
  const up = () => {
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
}

function Wheel({ segment, path, label }) {
  const values = {
    r: useValue(segment, `${path}.r`),
    g: useValue(segment, `${path}.g`),
    b: useValue(segment, `${path}.b`),
    y: useValue(segment, `${path}.y`),
    s: useValue(segment, `${path}.s`),
  };
  const set = (patch, key) => write(segment.id, Object.fromEntries(Object.entries(patch).map(([k, v]) => [`${path}.${k}`, Math.round(v * 100) / 100])), `${path}-${key}`);
  const [px, py] = rgbToPuck(values);
  const colorName = label === "Offset" || label === "Midtones" ? "Exposure" : "Brightness";

  // Left arc: saturation (bottom -1, top +1). Right arc: brightness.
  const slide = (side, key) => (event) =>
    drag(event, ([x, y]) => {
      const angle = (Math.atan2(y, side * x) * 180) / Math.PI;
      set({ [key]: Math.min(1, Math.max(-1, angle / SPREAD)) }, key);
    });
  const dot = (side, value) => polar(side > 0 ? value * SPREAD : 180 - value * SPREAD, ARC);

  return (
    <div className="clr-wheel">
      <div className="clr-wheel-h">
        <span>{label}</span>
        <IconButton icon="reset" title="Reset" onClick={() => reset(segment.id, Object.fromEntries(["r", "g", "b", "y", "s"].map((k) => [`${path}.${k}`, 0])))} />
      </div>
      <svg className="clr-disc" viewBox="0 0 136 128">
        <foreignObject x={CX - DISC} y={CY - DISC} width={DISC * 2} height={DISC * 2}>
          <div style={{ width: "100%", height: "100%", borderRadius: "50%", background: "radial-gradient(circle, #2a2a2c 0%, rgba(42,42,44,.85) 45%, rgba(42,42,44,0) 75%), conic-gradient(from 90deg, #f00, #f0f, #00f, #0ff, #0f0, #ff0, #f00)" }} />
        </foreignObject>
        <circle cx={CX} cy={CY} r={DISC} fill="transparent" style={{ cursor: "crosshair", touchAction: "none" }}
          onPointerDown={(e) => drag(e, ([x, y]) => set(puckToRgb(x / DISC, y / DISC, values), "puck"))}
          onDoubleClick={() => set({ r: 0, g: 0, b: 0 }, "puck-reset")} />
        <circle cx={CX + px * DISC} cy={CY - py * DISC} r="4" fill="none" stroke="#fff" strokeWidth="1.5" pointerEvents="none"><title>Color inclination</title></circle>
        {[[-1, "s", "Saturation", arc(180 + SPREAD, 180 - SPREAD)], [1, "y", colorName, arc(-SPREAD, SPREAD)]].map(([side, key, name, d]) => {
          const [x, y] = dot(side, values[key]);
          return (
            <g key={key}>
              <title>{name}</title>
              <path d={d} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="2" strokeLinecap="round" />
              <path d={d} fill="none" stroke="transparent" strokeWidth="12" style={{ cursor: "pointer", touchAction: "none" }} onPointerDown={slide(side, key)} onDoubleClick={() => set({ [key]: 0 }, key)} />
              <circle cx={x} cy={y} r="5" fill="#fff" style={{ cursor: "pointer", touchAction: "none" }} onPointerDown={slide(side, key)} onDoubleClick={() => set({ [key]: 0 }, key)} />
            </g>
          );
        })}
      </svg>
      <div className="clr-rgb">
        {[["r", "Red", "#FF0000"], ["g", "Green", "#00FF00"], ["b", "Blue", "#0000FF"]].map(([key, name, color]) => (
          <div key={key} title={name}>
            <i style={{ background: color }} />
            <ValueBox title={name} width={43} stepper={false} min={-1} max={1} step={0.01} value={values[key]} onChange={(v) => set({ [key]: v }, key)} />
          </div>
        ))}
      </div>
    </div>
  );
}
