// Timeline pop-ups: edit marker, marker list, replace clip and the custom
// keyframe curve.

import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { mediaUrl } from "../bridge.js";
import * as ops from "../../engine/ops.js";
import { findSegment, formatTimecode, US } from "../../engine/project.js";
import { bezier, BASIC_EASES, EASE_PRESETS } from "../../engine/keyframes.js";
import { useTimelineUI } from "./ui.js";
import { TIcon } from "./icons.jsx";
import { dragPointer, seconds } from "./geometry.js";
import { seek } from "./transport.js";

const close = () => useTimelineUI.getState().closeDialog();

export function TimelineDialogs() {
  const dialog = useTimelineUI((s) => s.dialog);
  useEffect(() => {
    if (!dialog) return undefined;
    const escape = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [dialog]);
  if (!dialog) return null;
  const Body = { marker: MarkerEdit, markers: MarkerList, replace: ReplaceClip, curve: CurveEdit }[dialog.type];
  // Keys typed inside a dialog are not timeline shortcuts.
  return (
    <div className="tl-modal" onPointerDown={close} onKeyDown={(e) => e.stopPropagation()}>
      <div className={`tl-dialog tl-dialog-${dialog.type}`} onPointerDown={(e) => e.stopPropagation()}>
        <Body dialog={dialog} />
      </div>
    </div>
  );
}

function MarkerEdit({ dialog }) {
  const marker = useEditor((s) => s.project.markers.find((m) => m.id === dialog.id));
  const fps = useEditor((s) => s.project.fps);
  const [label, setLabel] = useState(marker?.label || "");
  const [note, setNote] = useState(marker?.note || "");
  const [color, setColor] = useState(marker?.color || ops.MARKER_COLORS[0]);
  if (!marker) return null;
  const done = () => {
    const s = useEditor.getState();
    if (label !== marker.label || note !== (marker.note || "") || color !== marker.color) s.commit(ops.updateMarker(s.project, marker.id, { label, note, color }), { label: "Edit marker" });
    close();
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); done(); }}>
      <div className="tl-dialog-head"><span>Edit marker</span><span className="tl-dim">{formatTimecode(marker.time, fps)}</span></div>
      <input className="tl-field" autoFocus placeholder="Name" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
      <textarea className="tl-field" placeholder="Note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="tl-colors">
        {ops.MARKER_COLORS.map((c) => (
          <button type="button" key={c} className={c === color ? "on" : ""} onClick={() => setColor(c)} title={c}><i style={{ background: c }} /></button>
        ))}
      </div>
      <div className="tl-dialog-foot">
        <button type="button" className="tl-button" onClick={() => {
          const s = useEditor.getState();
          s.commit(ops.removeMarker(s.project, marker.id), { label: "Delete marker" });
          close();
        }}>Delete</button>
        <button type="submit" className="tl-button primary">Done</button>
      </div>
    </form>
  );
}

function MarkerList() {
  const project = useEditor((s) => s.project);
  const open = useTimelineUI((s) => s.openDialog);
  return (
    <>
      <div className="tl-dialog-head">
        <span>Markers</span>
        <button className="tl-iconbtn" title="Close" onClick={close}><TIcon name="close" size={14} /></button>
      </div>
      <div className="tl-list">
        {!project.markers.length && <div className="tl-empty-note">No markers. Press M to add one at the playhead.</div>}
        {project.markers.map((m) => (
          <div key={m.id} className="tl-list-row" onClick={() => seek(m.time)}>
            <i className="tl-dot" style={{ background: m.color }} />
            <span className="tl-dim">{formatTimecode(m.time, project.fps)}</span>
            <span className="tl-grow">{m.label || "Marker"}{m.note && <small>{m.note}</small>}</span>
            <button className="tl-button" onClick={(e) => { e.stopPropagation(); open({ type: "marker", id: m.id }); }}>Edit</button>
            <button className="tl-iconbtn" title="Delete marker" onClick={(e) => {
              e.stopPropagation();
              const s = useEditor.getState();
              s.commit(ops.removeMarker(s.project, m.id), { label: "Delete marker" });
            }}><TIcon name="trash" size={14} /></button>
          </div>
        ))}
      </div>
      <div className="tl-dialog-foot">
        <button className="tl-button" disabled={!project.markers.length} onClick={() => {
          const s = useEditor.getState();
          s.commit(ops.clearMarkers(s.project), { label: "Delete markers" });
        }}>Delete all</button>
      </div>
    </>
  );
}

function ReplaceClip({ dialog }) {
  const project = useEditor((s) => s.project);
  const mediaInfo = useEditor((s) => s.mediaInfo);
  const found = findSegment(project, dialog.segmentId);
  const [materialId, setMaterialId] = useState(null);
  const [start, setStart] = useState(0);
  const preview = useRef(null);
  const picked = materialId && project.materials[materialId];
  const kind = found?.track.kind;
  const need = found ? Math.round(found.segment.duration * (found.segment.speed || 1)) : 0;
  const slack = picked && picked.kind !== "image" ? Math.max(0, picked.duration - need) : 0;

  useEffect(() => {
    const el = preview.current;
    if (el && picked?.kind === "video") el.currentTime = start / US;
  }, [start, picked]);

  if (!found) return null;
  const choices = Object.values(project.materials).filter((m) => m.id !== found.segment.materialId && m.imported && (kind === "audio" ? m.kind === "audio" : m.kind === "video" || m.kind === "image"));
  const pick = (id) => {
    setMaterialId(id);
    setStart(0);
  };
  const importOne = async () => {
    const added = await useEditor.getState().importMedia();
    const match = added.find((m) => (kind === "audio" ? m.kind === "audio" : m.kind === "video" || m.kind === "image"));
    if (match) pick(match.id);
  };
  const replace = () => {
    const s = useEditor.getState();
    s.commit(ops.replaceClip(s.project, dialog.segmentId, materialId, { sourceStart: start }), { label: "Replace clip" });
    close();
  };

  return (
    <>
      <div className="tl-dialog-head">
        <span>Replace</span>
        <button className="tl-iconbtn" title="Close" onClick={close}><TIcon name="close" size={14} /></button>
      </div>
      <div className="tl-replace">
        <div className="tl-replace-list">
          <button className="tl-button" onClick={importOne}><TIcon name="plus" size={12} /> Import</button>
          {choices.map((m) => (
            <button key={m.id} className={`tl-replace-item ${m.id === materialId ? "on" : ""}`} onClick={() => pick(m.id)}>
              {mediaInfo[m.id]?.thumbnails?.[0] ? <img src={mediaInfo[m.id].thumbnails[0]} alt="" /> : <span className="tl-replace-blank"><TIcon name={m.kind === "audio" ? "audio" : "media"} /></span>}
              <span className="tl-grow">{m.name}</span>
              {m.duration ? <span className="tl-dim">{seconds(m.duration)}</span> : null}
            </button>
          ))}
        </div>
        <div className="tl-replace-preview">
          {!picked && <div className="tl-empty-note">Choose the new material.</div>}
          {picked?.kind === "video" && <video ref={preview} src={mediaUrl(picked)} muted preload="auto" />}
          {picked?.kind === "image" && <img src={mediaUrl(picked)} alt="" />}
          {picked?.kind === "audio" && <audio src={mediaUrl(picked)} controls />}
          {slack > 0 && (
            <label className="tl-replace-range">
              <span>Start at {seconds(start)}</span>
              <input type="range" min={0} max={slack} step={10000} value={start} onChange={(e) => setStart(Number(e.target.value))} />
              <span className="tl-dim">Uses {seconds(need)} of {seconds(picked.duration)}</span>
            </label>
          )}
          {picked && picked.kind !== "image" && picked.duration < need && (
            <div className="tl-warn">This material is shorter than the clip, so the clip will be shortened to {seconds(picked.duration / (found.segment.speed || 1))}.</div>
          )}
        </div>
      </div>
      <div className="tl-dialog-foot">
        <button className="tl-button" onClick={close}>Cancel</button>
        <button className="tl-button primary" disabled={!picked} onClick={replace}>Replace</button>
      </div>
    </>
  );
}

const PLOT = 220;

// Two draggable handles of a cubic bezier between a keyframe and the next.
function CurveEdit({ dialog }) {
  const named = [...BASIC_EASES, ...EASE_PRESETS].find((p) => p.ease === dialog.ease);
  const [points, setPoints] = useState(() => {
    if (Array.isArray(dialog.ease)) return dialog.ease;
    if (Array.isArray(named?.ease)) return named.ease;
    return dialog.ease === "linear" ? [0.25, 0.25, 0.75, 0.75] : [0.42, 0, 0.58, 1];
  });
  const svg = useRef(null);
  const [x1, y1, x2, y2] = points;
  const fn = bezier(...points);
  const px = (x) => 20 + x * PLOT;
  const py = (y) => 70 + (1 - y) * PLOT;
  const drag = (index) => (event) => {
    event.preventDefault();
    const move = (e) => {
      const box = svg.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - box.left - 20) / PLOT));
      const y = Math.max(-0.3, Math.min(1.3, 1 - (e.clientY - box.top - 70) / PLOT));
      setPoints((p) => p.map((v, i) => (i === index * 2 ? Math.round(x * 100) / 100 : i === index * 2 + 1 ? Math.round(y * 100) / 100 : v)));
    };
    dragPointer(move);
  };
  const path = Array.from({ length: 61 }, (_, i) => `${i ? "L" : "M"}${px(i / 60)} ${py(fn(i / 60))}`).join(" ");
  return (
    <>
      <div className="tl-dialog-head"><span>Custom curve</span><span className="tl-dim">{points.join(", ")}</span></div>
      <svg ref={svg} className="tl-bezier" width={PLOT + 40} height={PLOT + 140}>
        <rect x={20} y={70} width={PLOT} height={PLOT} />
        <line x1={px(0)} y1={py(0)} x2={px(x1)} y2={py(y1)} />
        <line x1={px(1)} y1={py(1)} x2={px(x2)} y2={py(y2)} />
        <path d={path} />
        <circle cx={px(x1)} cy={py(y1)} r={6} onPointerDown={drag(0)} />
        <circle cx={px(x2)} cy={py(y2)} r={6} onPointerDown={drag(1)} />
      </svg>
      <div className="tl-dialog-foot">
        <button className="tl-button" onClick={close}>Cancel</button>
        <button className="tl-button primary" onClick={() => {
          const s = useEditor.getState();
          s.commit(ops.setKeyframeEase(s.project, dialog.segmentId, dialog.paths, dialog.t, points), { label: "Keyframe easing" });
          close();
        }}>Done</button>
      </div>
    </>
  );
}
