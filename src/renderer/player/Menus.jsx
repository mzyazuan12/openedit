// The player's drop-down menus: header menu, social-media preview, playback
// quality, preview zoom and aspect ratio.

import { useState } from "react";
import { useEditor } from "../store.js";
import * as ops from "../../engine/ops.js";
import { RATIOS } from "../../engine/project.js";
import { CheckIcon, MinusIcon, PlusIcon } from "./icons.jsx";
import { ZOOM_MAX, ZOOM_MIN, snapZoom } from "./geometry.js";
import { SCOPES } from "../scopes/Scopes.jsx";

export const QUALITIES = [["full", "Full", 1], ["half", "1/2", 0.5], ["quarter", "1/4", 0.25]];

export function Row({ on, onClick, disabled, children, hint }) {
  return (
    <button type="button" className="ply-row" disabled={disabled} onClick={onClick}>
      <span className="ply-tick">{on && <CheckIcon size={12} />}</span>
      <span className="ply-label">{children}</span>
      {hint}
    </button>
  );
}

export function PlayerMenu({ quality, setQuality, scopesOn, setScopesOn, scopes, setScopes, loop, setLoop, onStill, hasMedia, close }) {
  return (
    <>
      <div className="ply-head">Preview quality</div>
      {QUALITIES.map(([id, label]) => <Row key={id} on={quality === id} onClick={() => setQuality(id)}>{label}</Row>)}
      <div className="ply-sep" />
      <Row on={scopesOn} onClick={() => setScopesOn(!scopesOn)}>Color oscilloscope</Row>
      {scopesOn && SCOPES.map((s) => (
        <div className="ply-sub" key={s.id}>
          <Row on={scopes.includes(s.id)} disabled={scopes.length === 1 && scopes.includes(s.id)}
            onClick={() => setScopes(scopes.includes(s.id) ? scopes.filter((x) => x !== s.id) : [...scopes, s.id])}>{s.label}</Row>
        </div>
      ))}
      <Row on={loop} onClick={() => setLoop(!loop)}>Loop playback</Row>
      <div className="ply-sep" />
      <Row disabled={!hasMedia} onClick={() => { close(); onStill(); }}>Export still frame</Row>
    </>
  );
}

const PLATFORMS = [["tiktok", "TikTok"], ["reels", "Instagram Reels"], ["shorts", "YouTube Shorts"]];

export function SafeMenu({ canvas }) {
  const safeArea = useEditor((s) => s.safeArea);
  const portrait = canvas.height > canvas.width;
  const pick = (id) => useEditor.setState({ safeArea: id });
  return (
    <>
      <div className="ply-title">Preview your video for social media</div>
      <div className="ply-subtitle">What you see may vary depending on your device.</div>
      <Row on={safeArea === "none"} onClick={() => pick("none")}>None</Row>
      {PLATFORMS.map(([id, label]) => <Row key={id} on={safeArea === id} disabled={!portrait} onClick={() => pick(id)}>{label}</Row>)}
      <Row on={safeArea === "title"} onClick={() => pick("title")}>Title safe area</Row>
    </>
  );
}

export function ZoomControls({ zoom, setZoom }) {
  const percent = Math.round(zoom * 100);
  const range = (ZOOM_MAX - ZOOM_MIN) * 100;
  return (
    <>
      <div className="ply-zoom">
        <button type="button" title="Zoom out player (Alt+Shift+-)" onClick={() => setZoom(snapZoom(percent - 10))}><MinusIcon size={14} /></button>
        <span className="ply-slider">
          <i style={{ left: `${((100 - ZOOM_MIN * 100) / range) * 100}%` }} />
          <input type="range" aria-label="Player zoom" min={ZOOM_MIN * 100} max={ZOOM_MAX * 100} step="1" value={percent} onChange={(e) => setZoom(snapZoom(Number(e.target.value)))} />
        </span>
        <button type="button" title="Zoom in player (Alt+Shift+=)" onClick={() => setZoom(snapZoom(percent + 10))}><PlusIcon size={14} /></button>
      </div>
      <div className="ply-presets">
        {[[1, "Fit"], [0.5, "50%"], [2, "200%"]].map(([value, label]) => (
          <button type="button" key={label} className={zoom === value ? "on" : ""} onClick={() => setZoom(value)}>{label}</button>
        ))}
        <span>{percent}%</span>
      </div>
    </>
  );
}

const RATIO_ROWS = [
  ["16:9", "16:9", 16, 9], ["4:3", "4:3", 16, 12], ["2.35:1", "2.35:1", 16, 7], ["2:1", "2:1", 16, 8], ["1.85:1", "1.85:1", 16, 9], null,
  ["9:16", "9:16", 9, 16], ["3:4", "3:4", 12, 16], ["5.8\"", "5.8-inch", 8, 16], ["1:1", "1:1", 16, 16],
];

export function applyRatio(project, ratio, size) {
  let width;
  let height;
  if (ratio === "original") {
    // The first clip's own size.
    const first = project.tracks.find((t) => t.main)?.segments[0];
    const material = first && project.materials[first.materialId];
    if (!material?.width) return false;
    [width, height] = [material.width, material.height];
  } else if (ratio === "custom") {
    [width, height] = size;
  } else [width, height] = RATIOS[ratio];
  const even = (v) => Math.max(16, Math.min(8192, Math.round(v / 2) * 2));
  useEditor.getState().commit(ops.setCanvas(project, { ratio, width: even(width), height: even(height) }), { label: "Ratio" });
  return true;
}

export function RatioMenu({ project, close }) {
  const [custom, setCustom] = useState(false);
  const [size, setSize] = useState([project.canvas.width, project.canvas.height]);
  const current = project.canvas.ratio;
  const pick = (ratio) => {
    if (applyRatio(project, ratio)) close();
    else useEditor.getState().showToast("Add a clip to the main track first.");
  };
  const apply = () => {
    if (size[0] >= 16 && size[1] >= 16) {
      applyRatio(project, "custom", size);
      close();
    }
  };
  return (
    <>
      <Row on={current === "original"} onClick={() => pick("original")}>Original</Row>
      <Row on={current === "custom"} onClick={() => setCustom((c) => !c)}>Custom</Row>
      {custom && (
        <div className="ply-custom">
          <input aria-label="Width" inputMode="numeric" value={size[0]} onChange={(e) => setSize([Number(e.target.value) || 0, size[1]])} />
          <span>×</span>
          <input aria-label="Height" inputMode="numeric" value={size[1]} onChange={(e) => setSize([size[0], Number(e.target.value) || 0])} onKeyDown={(e) => e.key === "Enter" && apply()} />
          <button type="button" onClick={apply}>OK</button>
        </div>
      )}
      <div className="ply-sep" />
      {RATIO_ROWS.map((row, i) => (row ? (
        <Row key={row[0]} on={current === row[0]} onClick={() => pick(row[0])} hint={<span className="ply-shape"><i style={{ width: row[2], height: row[3] }} /></span>}>{row[1]}</Row>
      ) : <div className="ply-sep" key={i} />))}
    </>
  );
}
