// Tracking: "Motion tracking" for text, stickers and overlays; camera tracking
// and mask tracking for video clips.

import { useState } from "react";
import { useEditor } from "../store.js";
import { Section, Combo, Switch, CheckRow } from "../audio/controls.jsx";
import { useJobs } from "../audio/jobs.js";
import { TrackBox, defaultBox } from "./TrackBox.jsx";
import { JobProgress } from "./VideoProcessingGroups.jsx";
import { trackFollow, trackCamera, trackMask, cancelTracking, removeTracking, trackKey } from "./track.js";
import { processingBlock } from "./apply.js";
import "./videotools.css";

const DIRECTIONS = [{ value: "both", label: "Both" }, { value: "forward", label: "Forward" }, { value: "backward", label: "Backward" }];

function DirectionRow({ value, onChange, disabled }) {
  return (
    <div className="vt-row">
      <span className="vt-label">Direction</span>
      <Combo className="vt-grow" value={value} options={DIRECTIONS} onChange={onChange} disabled={disabled} />
    </div>
  );
}

function StartRow({ label, busy, onClick, primary = true }) {
  return (
    <div className="vt-foot">
      <button type="button" className={`au-btn ${primary ? "primary" : ""}`} style={{ minWidth: 72 }} disabled={busy} onClick={onClick}>{label}</button>
    </div>
  );
}

export function TrackingPanel({ segment }) {
  const canvas = useEditor((s) => s.project.canvas);
  const job = useJobs((s) => s.jobs[trackKey(segment.id)]);
  const saved = segment.tracking?.type === "follow" ? segment.tracking : null;
  const [mode, setMode] = useState(saved ? "motion" : "none");
  const [enabled, setEnabled] = useState(Boolean(saved));
  const [box, setBox] = useState(() => defaultBox(canvas));
  const [direction, setDirection] = useState(saved?.direction || "both");
  const [scale, setScale] = useState(saved?.scale ?? true);
  const [distance, setDistance] = useState(saved?.distance ?? true);
  const busy = Boolean(job && !job.error);
  const active = enabled && mode === "motion";

  const toggle = (on) => {
    setEnabled(on);
    if (on) setMode("motion");
    else {
      cancelTracking(segment.id);
      removeTracking(segment.id);
      setMode("none");
    }
  };

  return (
    <div className="au-panel">
      <Section title="Tracking" defaultOpen checked={enabled} onCheck={toggle} onReset={() => toggle(false)} resetDisabled={!enabled}>
        <div className="vt-tiles">
          {[["none", "None"], ["motion", "Motion tracking"]].map(([id, label]) => (
            <button type="button" key={id} className={`vt-tile ${mode === id ? "on" : ""}`} onClick={() => toggle(id === "motion")}>
              <span>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  {id === "none" ? <><circle cx="12" cy="12" r="8" /><path d="M6.5 6.5l11 11" /></> : <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><circle cx="12" cy="12" r="3" /></>}
                </svg>
              </span>
              <span>{label}</span>
            </button>
          ))}
        </div>
        {active && (
          <>
            <DirectionRow value={direction} onChange={setDirection} disabled={busy} />
            <div className="vt-row"><span>Scale</span><span className="au-right"><Switch on={scale} onChange={setScale} /></span></div>
            <div className="vt-row"><span>Distance</span><span className="au-right"><Switch on={distance} onChange={setDistance} /></span></div>
            <div className="vt-note">Follow tracking object</div>
            <StartRow label={saved ? "Restart" : "Start"} busy={busy} onClick={() => trackFollow(segment.id, box, { direction, scale, distance })} />
            <JobProgress job={job} onCancel={() => cancelTracking(segment.id)} />
          </>
        )}
      </Section>
      {active && !busy && <TrackBox box={box} onChange={setBox} />}
    </div>
  );
}

export function CameraTrackingGroup({ segment, material }) {
  const canvas = useEditor((s) => s.project.canvas);
  const job = useJobs((s) => s.jobs[trackKey(segment.id)]);
  const saved = segment.tracking?.type === "camera" ? segment.tracking : null;
  const [enabled, setEnabled] = useState(Boolean(saved));
  const [box, setBox] = useState(() => defaultBox(canvas));
  const [direction, setDirection] = useState(saved?.direction || "both");
  const [fit, setFit] = useState(saved?.fit ?? true);
  const [lockSize, setLockSize] = useState(saved?.lockSize ?? false);
  const [blur, setBlur] = useState(false);
  const busy = Boolean(job && !job.error);
  const block = processingBlock(material);

  const toggle = (on) => {
    setEnabled(on);
    if (!on) {
      cancelTracking(segment.id);
      if (saved) removeTracking(segment.id);
    }
  };

  return (
    <div className="au-panel">
      <Section title="Camera tracking" checked={enabled} checkDisabled={Boolean(block)} onCheck={toggle} onReset={() => toggle(false)} resetDisabled={!enabled}>
        <div className="vt-note">Select an object to track.</div>
        <DirectionRow value={direction} onChange={setDirection} disabled={busy} />
        <CheckRow on={fit} onChange={setFit} label="Fit to canvas" />
        <CheckRow on={lockSize} onChange={setLockSize} label="Lock object size" />
        <CheckRow on={blur} onChange={setBlur} label="Blur canvas" />
        <StartRow label={saved ? "Restart" : "Start"} busy={busy} onClick={() => trackCamera(segment.id, box, { direction, fit, lockSize, blur })} />
        <JobProgress job={job} onCancel={() => cancelTracking(segment.id)} />
      </Section>
      {enabled && !busy && <TrackBox box={box} onChange={setBox} />}
    </div>
  );
}

// For the Mask sub-tab: shown once the clip has a mask.
export function TrackMaskGroup({ segment }) {
  const job = useJobs((s) => s.jobs[trackKey(segment.id)]);
  const [direction, setDirection] = useState("both");
  const busy = Boolean(job && !job.error);
  if (!segment.mask) return null;
  const tracked = segment.tracking?.type === "mask";
  return (
    <div className="au-panel">
      <Section title="Track mask" defaultOpen collapsible={false} onReset={() => removeTracking(segment.id)} resetDisabled={!tracked}>
        <DirectionRow value={direction} onChange={setDirection} disabled={busy} />
        <StartRow label="Track" primary={false} busy={busy} onClick={() => trackMask(segment.id, { direction })} />
        <JobProgress job={job} onCancel={() => cancelTracking(segment.id)} />
      </Section>
    </div>
  );
}
