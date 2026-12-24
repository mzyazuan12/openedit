// Video > Basic groups: Blend, Motion blur and Canvas.

import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { PATTERNS, drawPattern } from "../../engine/effects/_patterns.js";
import { bridge } from "../bridge.js";
import { Group, Row, Slider, Combo, IconButton } from "./ui.jsx";
import { write, editSegment, reset, useValue } from "./edit.js";
import "./color.css";

export const BLEND_MODES = [["normal", "Normal"], ["darken", "Darken"], ["multiply", "Multiply"], ["color-burn", "Color burn"], ["linear-burn", "Linear burn"], ["lighten", "Brighten"], ["screen", "Screen"], ["color-dodge", "Color dodge"], ["overlay", "Overlay"], ["soft-light", "Soft light"], ["hard-light", "Hard light"]];

const useSegment = (segment) => useEditor((s) => findSegment(s.project, segment.id)?.segment);

export function BlendGroup({ segment }) {
  const current = useSegment(segment) || segment;
  const opacity = useValue(current, "opacity", 1);
  const mode = current.blend || "normal";
  const on = !current.blendOff;
  const modes = BLEND_MODES.some(([id]) => id === mode) ? BLEND_MODES : [...BLEND_MODES, [mode, mode]];
  // Switching the group off keeps the settings so switching on restores them.
  const toggle = (value) =>
    editSegment(current.id, (s) => (value
      ? { ...s, ...(s.blendOff || {}), blendOff: null }
      : { ...s, blendOff: { blend: s.blend || "normal", opacity: s.opacity ?? 1 }, blend: "normal", opacity: 1 }), { label: "Blend" });
  const keys = { segment: current, paths: ["opacity"], defaults: { opacity: 1 } };
  return (
    <Group title="Blend" checked={on} onCheck={toggle} keyframes={keys} onReset={() => reset(current.id, { opacity: 1, blend: "normal", blendOff: null })}>
      <Row label="Mode">
        <Combo label="Mode" value={mode} options={modes.map(([value, label]) => ({ value, label }))} onChange={(blend) => write(current.id, { blend, blendOff: null })} />
      </Row>
      <Slider label="Opacity" def={100} value={Math.round(opacity * 100)} onChange={(v) => write(current.id, { opacity: v / 100 }, "opacity")} keyframes={keys} />
    </Group>
  );
}

const BLUR_DEFAULT = { on: true, blur: 50, blend: 100, direction: "both", speed: 1 };

export function MotionBlurGroup({ segment }) {
  const current = useSegment(segment) || segment;
  const blur = useValue(current, "motionBlur.blur", 50);
  const blend = useValue(current, "motionBlur.blend", 100);
  const on = Boolean(current.motionBlur?.on);
  const set = (key, value) => write(current.id, on ? { [`motionBlur.${key}`]: value } : { motionBlur: { ...BLUR_DEFAULT, [key]: value } }, `motion-${key}`);
  return (
    <Group key={on ? "on" : "off"} title="Motion blur" checked={on} defaultOpen={on}
      onCheck={(v) => write(current.id, v ? { motionBlur: { ...BLUR_DEFAULT, ...(current.motionBlur || {}), on: true } } : { "motionBlur.on": false })}
      onReset={() => reset(current.id, { motionBlur: null })}
      right={<span title="Blurs movement inside the video and movement made with keyframes or animations."><IconButton icon="help" title="Blurs movement in the video and keyframed movement" /></span>}>
      <Slider label="Blur" def={50} value={blur} onChange={(v) => set("blur", v)} />
      <Slider label="Blend" def={100} value={blend} onChange={(v) => set("blend", v)} />
      <Row label="Direction">
        <Combo label="Direction" value={current.motionBlur?.direction || "both"} onChange={(v) => set("direction", v)} options={[{ value: "both", label: "Both" }, { value: "forward", label: "Forward" }, { value: "backward", label: "Backward" }]} />
      </Row>
      <Row label="Speed">
        <Combo label="Speed" value={String(current.motionBlur?.speed || 1)} onChange={(v) => set("speed", Number(v))} options={[{ value: "1", label: "Once" }, { value: "2", label: "Twice" }, { value: "4", label: "4 times" }, { value: "6", label: "6 times" }]} />
      </Row>
    </Group>
  );
}

// ---------------------------------------------------------------- canvas

const BLUR_LEVELS = [6.25, 37.5, 75, 100];
const COLORS = ["#000000", "#ffffff", "#7f7f7f", "#e64444", "#e69444", "#f2f224", "#45e644", "#45e6e6", "#4595e6", "#9545e6", "#e644e6", "#ffb3ba", "#ffdfba", "#ffffba", "#baffc9", "#bae1ff", "#5c1a1a", "#5c3a1a", "#2f4f2f", "#1a3a5c", "#3a1a5c", "#c0c0c0", "#404040", "#f5e6d3"];

export function CanvasGroup({ segment }) {
  const current = useSegment(segment) || segment;
  const project = useEditor((s) => s.project);
  // The project's plain black default counts as no canvas.
  const fallback = project.canvas.background;
  const plain = !fallback || (fallback.type === "color" && (fallback.color || "#000000") === "#000000");
  const value = current.background || (plain ? null : fallback);
  const type = value?.type && value.type !== "none" ? value.type : "none";
  const [more, setMore] = useState(false);
  const set = (background, key = "canvas") => editSegment(current.id, (s) => ({ ...s, background }), { mergeKey: key, label: "Canvas" });
  const applyAll = () => {
    const state = useEditor.getState();
    const main = state.project.tracks.find((t) => t.main);
    const chosen = value || { type: "none" };
    let next = ops.setCanvas(state.project, { background: chosen });
    next = { ...next, tracks: next.tracks.map((t) => (t.id === main?.id ? { ...t, segments: t.segments.map((s) => ({ ...s, background: chosen })) } : t)) };
    state.commit(next, { label: "Canvas apply to all" });
    state.showToast("Canvas applied to all clips.");
  };
  const enable = (next) => {
    // "none" is stored so it also overrides a project-wide canvas.
    if (next === "none") return set(plain ? null : { type: "none" });
    if (next === "blur") return set({ type: "blur", blur: 37.5 });
    if (next === "color") return set({ type: "color", color: "#000000" });
    return set({ type: "pattern", pattern: PATTERNS[0].id });
  };
  const importImage = async () => {
    const files = (await bridge.media.import()) || [];
    const image = files.find((f) => f.kind === "image" && !f.error);
    if (image) set({ type: "image", image: image.path });
    else if (files.length) useEditor.getState().showToast("Choose a picture file for the canvas.");
  };
  const colors = more ? COLORS : COLORS.slice(0, 11);
  return (
    <Group title="Canvas" checked={type !== "none"} onCheck={(v) => enable(v ? "blur" : "none")} right={<button type="button" className="clr-btn" onClick={applyAll}>Apply to all</button>}>
      <Combo label="Canvas type" value={type === "image" ? "pattern" : type} onChange={enable} options={[{ value: "none", label: "None" }, { value: "blur", label: "Blur" }, { value: "color", label: "Color" }, { value: "pattern", label: "Pattern" }]} />
      {type === "blur" && (
        <div className="clr-blurs">
          {BLUR_LEVELS.map((level, i) => (
            <button type="button" key={level} className={`clr-blur ${value.blur === level ? "on" : ""}`} title={`Blur ${i + 1}`} aria-label={`Blur ${i + 1}`} onClick={() => set({ type: "blur", blur: level })}>
              <span style={{ filter: `blur(${[1, 4, 8, 14][i]}px)` }} />
            </button>
          ))}
        </div>
      )}
      {type === "color" && (
        <>
          <div className="clr-colors">
            <label className="clr-color" title="Custom colour" style={{ background: "conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}>
              <input type="color" aria-label="Custom colour" value={value.color || "#000000"} onChange={(e) => set({ type: "color", color: e.target.value }, "canvas-color")} />
            </label>
            {colors.map((color) => <button type="button" key={color} title={color} aria-label={color} className={`clr-color ${value.color === color ? "on" : ""}`} style={{ background: color }} onClick={() => set({ type: "color", color })} />)}
          </div>
          <button type="button" className="clr-more" title={more ? "Fold" : "Unfold"} onClick={() => setMore(!more)}>
            <svg width="12" height="8" viewBox="0 0 12 8" style={{ transform: more ? "rotate(180deg)" : "none" }}><path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" /></svg>
          </button>
        </>
      )}
      {(type === "pattern" || type === "image") && (
        <div className="clr-tiles">
          {PATTERNS.map((p) => <PatternTile key={p.id} id={p.id} name={p.name} on={value.pattern === p.id && type === "pattern"} onClick={() => set({ type: "pattern", pattern: p.id })} />)}
          <button type="button" className={`clr-tile ${type === "image" ? "on" : ""}`} title="Use your own picture" onClick={importImage}>+ Image</button>
        </div>
      )}
    </Group>
  );
}

function PatternTile({ id, name, on, onClick }) {
  const ref = useRef(null);
  useEffect(() => drawPattern(id, ref.current.getContext("2d"), 124, 124), [id]);
  return (
    <button type="button" className={`clr-tile ${on ? "on" : ""}`} title={name} aria-label={name} onClick={onClick}>
      <canvas ref={ref} width="124" height="124" />
    </button>
  );
}
