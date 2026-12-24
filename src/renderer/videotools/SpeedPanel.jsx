// Speed, "Standard": speed, duration, pitch and smooth slow-mo. (Curve speed
// has its own panel.)

import { useRef } from "react";
import { useEditor } from "../store.js";
import * as ops from "../../engine/ops.js";
import { US } from "../../engine/project.js";
import { Section, Track, NumberBox, Combo, Switch } from "../audio/controls.jsx";
import { useJobs } from "../audio/jobs.js";
import { setProcessing, cancelProcessing, processingBlock, originalOf, jobKey } from "./apply.js";
import { JobProgress } from "./VideoProcessingGroups.jsx";
import "./videotools.css";

// The slider's stops sit at equal distances, with linear speed between them.
const STOPS = [0.1, 1, 2, 5, 10, 100];

export function speedToPosition(speed) {
  const v = Math.min(100, Math.max(0.1, speed));
  const i = Math.max(1, STOPS.findIndex((s) => s >= v));
  return i - 1 + (v - STOPS[i - 1]) / (STOPS[i] - STOPS[i - 1]);
}

export function positionToSpeed(position) {
  const i = Math.min(STOPS.length - 2, Math.max(0, Math.floor(position)));
  const v = STOPS[i] + (STOPS[i + 1] - STOPS[i]) * Math.min(1, Math.max(0, position - i));
  return Math.round(v * (v < 10 ? 20 : 2)) / (v < 10 ? 20 : 2);
}

const seconds = (us) => `${(us / US).toFixed(1)}s`;

export function SpeedStandardPanel({ segment, material }) {
  const project = useEditor((s) => s.project);
  const job = useJobs((s) => s.jobs[jobKey(segment.id)]);
  const timer = useRef(null);
  const speed = segment.speed || 1;
  const span = Math.round(segment.duration * speed);
  const video = material?.kind === "video";
  const smooth = segment.processing?.smooth || null;
  const source = video ? originalOf(project, segment).material : null;
  const block = video ? processingBlock(source) : null;

  const setSpeed = (value) => {
    const state = useEditor.getState();
    state.commit(ops.setSpeed(state.project, segment.id, value), { mergeKey: `${segment.id}:speed`, label: "Speed" });
    if (!smooth) return;
    // The interpolated file depends on the speed: make it again once settled.
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setProcessing(segment.id, { smooth }), 900);
  };
  const reset = () => {
    const state = useEditor.getState();
    let next = ops.setSpeed(state.project, segment.id, 1);
    next = ops.updateSegment(next, segment.id, { keepPitch: true });
    state.commit(next, { label: "Reset speed" });
    if (smooth) setProcessing(segment.id, { smooth: null });
  };

  return (
    <div className="au-panel">
      <div>
        <span className="au-label">Speed</span>
        <div className="au-line">
          <Track value={speedToPosition(speed)} min={0} max={STOPS.length - 1} step={0.001} ticks={STOPS.map((_, i) => i)} onChange={(p) => setSpeed(positionToSpeed(p))} />
          <NumberBox value={speed} min={0.1} max={100} step={0.1} decimals={2} unit="x" onChange={setSpeed} />
        </div>
      </div>
      <div style={{ margin: "12px 0" }}>
        <span className="au-label" style={{ marginBottom: 4 }}>Duration</span>
        <div className="vt-duration">
          <em>{seconds(span)}</em>
          <span>→</span>
          <input key={segment.duration} defaultValue={seconds(segment.duration)} style={{ width: 80, textAlign: "right", background: "transparent", border: 0, color: "inherit", outline: "none" }}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); }}
            onBlur={(e) => {
              const value = parseFloat(e.target.value);
              if (value > 0 && Math.abs(value * US - segment.duration) > 50_000) setSpeed(span / (value * US));
              else e.target.value = seconds(segment.duration);
            }} />
        </div>
      </div>
      <div className="vt-row" style={{ marginBottom: 16 }}>
        <span>Change audio pitch</span>
        <span className="au-right"><Switch on={segment.keepPitch === false} onChange={(on) => useEditor.getState().update(segment.id, { keepPitch: !on })} /></span>
      </div>
      {video && (
        <Section title="Smooth slow-mo" checked={Boolean(smooth)} checkDisabled={Boolean(block)} onCheck={(on) => setProcessing(segment.id, { smooth: on ? "blend" : null })}>
          <Combo value={smooth || "blend"} disabled={Boolean(block)} onChange={(v) => setProcessing(segment.id, { smooth: v })}
            options={[{ value: "blend", label: "Frame blending" }, { value: "flow", label: "Optical flow" }]} />
          <div className="vt-note">{smooth === "flow" ? "Longer time, better quality" : "Generating is faster"}</div>
          <div className="vt-note">Only applied to slow-mo videos</div>
          {job?.changed?.includes("smooth") && <JobProgress job={job} onCancel={() => cancelProcessing(segment.id)} />}
        </Section>
      )}
      <div className="vt-foot">
        <button type="button" className="au-btn" onClick={reset}>Reset</button>
      </div>
    </div>
  );
}
