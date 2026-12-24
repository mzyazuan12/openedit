// Nothing selected: the project's details, with "Modify" for its settings.

import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { RATIOS } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { Combo, Row, Segmented, Switch } from "../color/ui.jsx";
import { useSettings } from "../settings/settingsStore.js";

const SIZES = [[480, "480P"], [720, "720P"], [1080, "1080P"], [1440, "2K"], [2160, "4K"]];
const RATES = ["23.976", "24", "25", "29.97", "30", "50", "59.94", "60"];

export function ProjectDetails() {
  const project = useEditor((s) => s.project);
  const proxy = useSettings((s) => s.values.proxyEnabled);
  const [paths, setPaths] = useState(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    bridge.app?.paths?.().then(setPaths).catch(() => {});
  }, []);
  const { ratio, width, height } = project.canvas;
  const rows = [
    ["Name", project.name],
    ["Save to", paths?.projects ? `${paths.projects}/${project.id}` : "This device"],
    ["Color space", "Rec. 709 SDR"],
    ["Ratio", ratio === "original" ? "Original" : ratio],
    ["Resolution", `${width}x${height}`],
    ["Frame rate", `${Number(project.fps).toFixed(2)}fps`],
    ["Imported media", "Stay in original location"],
    ["Proxy", proxy ? "Turned on" : "Turned off"],
  ];
  return (
    <div className="pane inspector">
      <div className="itabs"><span className="itab title">Details</span></div>
      <div className="ibody ins-details">
        {rows.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}
      </div>
      <div className="ins-foot"><button type="button" className="clr-btn" onClick={() => setEditing(true)}>Modify</button></div>
      {editing && <ProjectSettings onClose={() => setEditing(false)} />}
    </div>
  );
}

export function ProjectSettings({ onClose }) {
  const project = useEditor((s) => s.project);
  const proxyOn = useSettings((s) => s.values.proxyEnabled);
  const saveSettings = useSettings((s) => s.save);
  const [tab, setTab] = useState("details");
  const [name, setName] = useState(project.name);
  const [ratio, setRatio] = useState(project.canvas.ratio);
  const [fps, setFps] = useState(String(project.fps));
  const short = Math.min(project.canvas.width, project.canvas.height);
  const [size, setSize] = useState(short);
  const [proxy, setProxy] = useState(proxyOn);
  const save = () => {
    const s = useEditor.getState();
    const [w, h] = RATIOS[ratio] || [s.project.canvas.width, s.project.canvas.height];
    const k = size / Math.min(w, h);
    const even = (v) => Math.round((v * k) / 2) * 2;
    let next = s.project;
    if (ratio !== project.canvas.ratio || size !== short) next = ops.setCanvas(next, { ratio, width: even(w), height: even(h) });
    if (name.trim() !== next.name || Number(fps) !== Number(next.fps)) next = { ...next, name: name.trim() || next.name, fps: Number(fps) };
    s.commit(next, { label: "Project settings" });
    if (proxy !== proxyOn) saveSettings({ proxyEnabled: proxy });
    onClose();
  };
  const ratios = RATIOS[ratio] ? Object.keys(RATIOS) : [ratio, ...Object.keys(RATIOS)];
  const sizes = SIZES.some(([v]) => v === size) ? SIZES : [[size, `${size}P`], ...SIZES];
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal ins-settings" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose(); }}>
        <div className="modal-h">Project settings</div>
        <Segmented tabs={[["details", "Details"], ["performance", "Performance"]]} value={tab} onChange={setTab} />
        {tab === "details" ? (
          <div className="ins-form">
            <strong>Details</strong>
            <Row label="Name"><input className="ins-input" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} /></Row>
            <Row label="Imported media"><span className="clr-note">Stay in original location</span></Row>
            <hr />
            <strong>Timeline settings</strong>
            <Row label="Aspect ratio"><Combo label="Aspect ratio" value={ratio} options={ratios.map((r) => ({ value: r, label: r === "original" ? "Original" : r === "custom" ? "Custom" : r }))} onChange={setRatio} /></Row>
            <Row label="Resolution"><Combo label="Resolution" value={String(size)} options={sizes.map(([v, label]) => ({ value: String(v), label }))} onChange={(v) => setSize(Number(v))} /></Row>
            <Row label="Frame rate"><Combo label="Frame rate" value={fps} options={(RATES.includes(fps) ? RATES : [fps, ...RATES]).map((v) => ({ value: v, label: `${v} fps` }))} onChange={setFps} /></Row>
          </div>
        ) : (
          <div className="ins-form">
            <div className="clr-row ins-spread"><span>Proxy</span><Switch label="Proxy" on={proxy} onChange={setProxy} /></div>
            <span className="clr-note">Turn on proxy to speed up editing, and video quality won't be affected. Videos above 720P get a small preview copy; exports always use the originals.</span>
          </div>
        )}
        <div className="ins-actions"><button type="button" className="clr-btn primary" onClick={save}>Save</button><button type="button" className="clr-btn" onClick={onClose}>Cancel</button></div>
      </div>
    </div>
  );
}
