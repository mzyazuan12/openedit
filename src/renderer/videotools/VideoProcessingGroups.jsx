// The processing groups of a video clip's "Basic" tab, in order: Stabilize,
// Enhance quality, Reduce image noise, Optical flow, Auto reframe, Super
// resolution, Remove flickers.

import { useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import * as ops from "../../engine/ops.js";
import { RATIOS, US, findSegment } from "../../engine/project.js";
import { Section, Combo } from "../audio/controls.jsx";
import { useJobs } from "../audio/jobs.js";
import { setProcessing, cancelProcessing, processingBlock, originalOf, spanOf, jobKey, minSpeedOf } from "./apply.js";
import "./videotools.css";

export function JobProgress({ job, onCancel }) {
  if (!job) return null;
  if (job.error) return <div className="vt-note" style={{ color: "#d4a500" }}>{job.error}</div>;
  return (
    <div className="vt-progress">
      <span>{job.label || "Processing"}</span>
      <div className="vt-bar"><i style={{ width: `${Math.round((job.progress || 0) * 100)}%` }} /></div>
      <span>{Math.round((job.progress || 0) * 100)}%</span>
      <button type="button" className="au-btn" onClick={onCancel}>Cancel</button>
    </div>
  );
}

const STABILIZE = [{ value: 2, label: "Recommended" }, { value: 1, label: "Minimum cut" }, { value: 3, label: "Most stable" }];
const FLICKER_MODE = [{ value: "flashlight", label: "Flashlight" }, { value: "timelapse", label: "Time-lapse" }];
const FLICKER_LEVEL = [{ value: "low", label: "Weaker" }, { value: "medium", label: "Recommended" }, { value: "high", label: "Stronger" }];

export function VideoProcessingGroups({ segment, material }) {
  const project = useEditor((s) => s.project);
  const job = useJobs((s) => s.jobs[jobKey(segment.id)]);
  if (material?.kind !== "video") return null;
  const source = originalOf(project, segment).material || material;
  const block = processingBlock(source) || (bridge.videoTools ? null : "These tools need the desktop app.");
  const spec = segment.processing || {};
  const set = (patch) => setProcessing(segment.id, patch);
  const busy = Boolean(job && !job.error);
  // Progress shows under the group that was just changed.
  const progressFor = (key) => (job?.changed?.includes(key) || (job?.error && job.changed == null) ? <JobProgress job={job} onCancel={() => cancelProcessing(segment.id)} /> : null);
  const toggle = (title, key, value, { help, children } = {}) => (
    <Section title={title} help={help} checked={Boolean(spec[key])} checkDisabled={Boolean(block)} collapsible={Boolean(children)}
      onCheck={(on) => set({ [key]: on ? value : null })} onReset={() => spec[key] && set({ [key]: null })} resetDisabled={!spec[key]}>
      {children || progressFor(key) ? <>{children}{progressFor(key)}</> : null}
    </Section>
  );
  const speed = minSpeedOf(segment);

  return (
    <div className="au-panel vt-groups">
      {block && <div className="vt-note" style={{ marginBottom: 12 }}>{block}</div>}
      {toggle("Stabilize", "stabilize", 2, {
        children: (
          <div className="vt-row">
            <span className="vt-label">Level</span>
            <Combo className="vt-grow" value={spec.stabilize || 2} options={STABILIZE} disabled={Boolean(block)} onChange={(v) => set({ stabilize: v })} />
          </div>
        ),
      })}
      {toggle("Enhance quality", "quality", "hd", {
        help: "Sharpens and cleans up the picture. It is image filtering, not AI.",
        children: (
          <div className="vt-row">
            <span className="vt-label">Level</span>
            <Combo className="vt-grow" value={spec.quality || "hd"} options={[{ value: "hd", label: "HD" }, { value: "uhd", label: "UHD" }]} disabled={Boolean(block)} onChange={(v) => set({ quality: v })} />
          </div>
        ),
      })}
      {toggle("Reduce image noise", "denoise", "weak", {
        children: (
          <div className="vt-row">
            <span className="vt-label">Level</span>
            <Combo className="vt-grow" value={spec.denoise || "weak"} options={[{ value: "weak", label: "Weak" }, { value: "strong", label: "Strong" }]} disabled={Boolean(block)} onChange={(v) => set({ denoise: v })} />
          </div>
        ),
      })}
      {toggle("Optical flow", "flow", 60, {
        help: "Creates in-between frames by following motion, to raise the frame rate.",
        children: (
          <>
            <div className="vt-row">
              <span className="vt-label">Frame rate:</span>
              <Combo className="vt-grow" value={spec.flow || 60} options={[30, 50, 60].map((v) => ({ value: v, label: `${v} fps` }))} disabled={Boolean(block)} onChange={(v) => set({ flow: v })} />
            </div>
            {spec.smooth && speed < 1 ? <div className="vt-note">Smooth slow-mo is on for this clip and already sets its frame rate.</div> : null}
          </>
        ),
      })}
      <AutoReframe segment={segment} material={source} />
      <Section title="Super resolution" help="Upscales with Lanczos filtering and sharpening. It does not invent detail."
        checked={Boolean(spec.superRes)} checkDisabled={Boolean(block) || (!spec.superRes && spanOf(segment) > 30 * US + US / 2)}
        summary={spanOf(segment) > 30 * US + US / 2 ? "Up to 30 s" : ""} onCheck={(on) => set({ superRes: on ? "1080p" : null })}
        onReset={() => spec.superRes && set({ superRes: null })} resetDisabled={!spec.superRes}>
        <div className="vt-row">
          <span className="vt-label">Resolution</span>
          <Combo className="vt-grow" value={spec.superRes || "1080p"} options={[{ value: "1080p", label: "1080P" }, { value: "1440p", label: "2K" }, { value: "4k", label: "4K" }]} disabled={Boolean(block) || spanOf(segment) > 30 * US + US / 2} onChange={(v) => set({ superRes: v })} />
        </div>
        {progressFor("superRes")}
      </Section>
      {toggle("Remove flickers", "deflicker", { mode: "flashlight", strength: "medium" }, {
        children: (
          <>
            <div className="vt-row">
              <span className="vt-label">Mode</span>
              <Combo className="vt-grow" value={spec.deflicker?.mode || "flashlight"} options={FLICKER_MODE} disabled={Boolean(block)} onChange={(mode) => set({ deflicker: { strength: "medium", ...spec.deflicker, mode } })} />
            </div>
            <div className="vt-row" title="Select Weaker if picture changes fast. Select Stronger if picture changes slowly.">
              <span className="vt-label">Level</span>
              <Combo className="vt-grow" value={spec.deflicker?.strength || "medium"} options={FLICKER_LEVEL} disabled={Boolean(block)} onChange={(strength) => set({ deflicker: { mode: "flashlight", ...spec.deflicker, strength } })} />
            </div>
          </>
        ),
      })}
      {busy && !job.changed?.length ? <JobProgress job={job} onCancel={() => cancelProcessing(segment.id)} /> : null}
    </div>
  );
}

const ASPECTS = Object.keys(RATIOS).map((r) => ({ value: r, label: r }));
const STABILITY = [{ value: 1, label: "Flexible" }, { value: 2, label: "Default" }, { value: 3, label: "Stable" }];
const CAMERA = [{ value: 0, label: "Fast" }, { value: 300_000, label: "Default" }, { value: 1_200_000, label: "Slow" }];

// Averages keys within `window` µs, for a camera that moves more lazily.
function smoothKeys(keys, window) {
  if (!window) return keys;
  return keys.map((key) => {
    const near = keys.filter((k) => Math.abs(k.t - key.t) <= window);
    return { ...key, v: near.reduce((sum, k) => sum + k.v, 0) / near.length };
  });
}

function AutoReframe({ segment, material }) {
  const project = useEditor((s) => s.project);
  const job = useJobs((s) => s.jobs[`${segment.id}:reframe`]);
  const [ratio, setRatio] = useState(segment.reframe?.ratio || (project.canvas.width > project.canvas.height ? "9:16" : "16:9")); // the other way round
  const [stability, setStability] = useState(2);
  const [camera, setCamera] = useState(300_000);
  const busy = Boolean(job && !job.error);
  const done = Boolean(segment.reframe);
  const block = bridge.ai?.reframe ? processingBlock(material) : "Auto reframe needs the desktop app.";

  const apply = async () => {
    const key = `${segment.id}:reframe`;
    const [width, height] = RATIOS[ratio];
    const before = useEditor.getState().project.canvas;
    const canvas = { ...before, ratio, width, height };
    useJobs.getState().start(key, "Finding the subject");
    const off = bridge.ai.onProgress?.((p) => p.task === "reframe" && useJobs.getState().update(key, { progress: p.progress }));
    try {
      const source = originalOf(useEditor.getState().project, segment);
      const result = await bridge.ai.reframe({ path: source.material.path, start: source.sourceStart, duration: spanOf(segment), canvas, width: source.material.width, height: source.material.height, smoothness: stability });
      const state = useEditor.getState();
      const now = findSegment(state.project, segment.id)?.segment;
      if (!now) return useJobs.getState().done(key);
      const speed = now.speed || 1;
      const list = (axis) => smoothKeys(result.keys.map((k) => ({ t: Math.round(k.t / speed), v: k[axis], ease: "easeInOut" })), camera);
      const previous = now.reframe?.original || { x: now.keyframes?.["transform.x"] || [], y: now.keyframes?.["transform.y"] || [], scale: now.transform?.scale ?? 1 };
      let next = ops.setCanvas(state.project, { ratio, width, height });
      next = ops.updateSegment(next, segment.id, {
        keyframes: { ...(now.keyframes || {}), "transform.x": list("x"), "transform.y": list("y") },
        transform: { scale: result.scale },
        reframe: { ratio, original: previous },
      });
      state.commit(next, { label: "Auto reframe" });
      useJobs.getState().done(key);
    } catch (error) {
      useJobs.getState().fail(key, error.message);
    } finally {
      off?.();
    }
  };

  const reset = () => {
    const saved = segment.reframe?.original;
    if (!saved) return;
    useEditor.getState().update(segment.id, { keyframes: { ...(segment.keyframes || {}), "transform.x": saved.x, "transform.y": saved.y }, transform: { scale: saved.scale }, reframe: null });
  };

  return (
    <Section title="Auto reframe" help="Changes the project ratio and keeps the subject in frame." checked={done} checkDisabled={Boolean(block) || busy}
      onCheck={(on) => (on ? apply() : reset())} onReset={reset} resetDisabled={!done}>
      {[["Aspect ratio", ratio, ASPECTS, setRatio], ["Image stabilization", stability, STABILITY, setStability], ["Camera moving speed", camera, CAMERA, setCamera]].map(([label, value, options, onChange]) => (
        <div className="vt-row" key={label}>
          <span className="vt-label">{label}</span>
          <Combo className="vt-grow" value={value} options={options} disabled={Boolean(block) || busy} onChange={onChange} />
        </div>
      ))}
      {block && <div className="vt-note">{block}</div>}
      <div className="vt-foot">
        <button type="button" className="au-btn" style={{ minWidth: 78, height: 22 }} disabled={Boolean(block) || busy} onClick={apply}>Apply</button>
      </div>
      {job && <JobProgress job={job} onCancel={() => useJobs.getState().done(`${segment.id}:reframe`)} />}
    </Section>
  );
}
