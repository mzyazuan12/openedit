// One clip on a track: header badges, filmstrip, waveform, volume line, fade
// handles, keyframe flags, trim grips and the transition block.

import { useLayoutEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import * as ops from "../../engine/ops.js";
import { sourceTimeAt } from "../../engine/resolve.js";
import { formatTimecode, US } from "../../engine/project.js";
import { keyTimes } from "../../engine/keyframes.js";
import { TIcon } from "./icons.jsx";
import { dragPointer, fromDb, toDb } from "./geometry.js";
import { openKeyMenu, dragKeys } from "./KeyframeLane.jsx";

const HEADER = 18;
const WAVE = 16;

// Media info for thumbnails and waveforms: extracted audio borrows its video's,
// a compound clip shows its first clip.
function mediaFor(material, materials, mediaInfo) {
  if (!material) return { info: null, source: null };
  if (material.kind === "compound") {
    const inner = material.timeline.tracks.flatMap((t) => (t.kind === "video" ? t.segments : [])).map((s) => materials[s.materialId]).find((m) => m && m.kind !== "compound");
    return { info: inner ? mediaInfo[inner.id] : null, source: inner || null };
  }
  return { info: mediaInfo[material.id] || mediaInfo[material.extractedFrom] || null, source: material };
}

export function clipName(segment, material) {
  if (!material) return "Missing media";
  if (material.kind === "text") return segment.text ?? material.text ?? "Text";
  if (material.kind === "sticker") return material.emoji || material.name || "Sticker";
  if (material.kind === "adjust") return material.name && material.name !== "adjust" ? material.name : "Adjustment";
  return material.name || "Clip";
}

function badges(segment, material, groupNumber) {
  const list = [];
  if (segment.filter?.id) list.push(["filter", "Filter"]);
  if (segment.effects?.length) list.push(["effect", "Effect"]);
  if (segment.speedCurve) list.push(["speed", "Curve speed"]);
  else if ((segment.speed || 1) !== 1) list.push(["speed", `Speed ${Number((segment.speed || 1).toFixed(2))}X`]);
  if (segment.reverse) list.push(["reverse", "Reversed"]);
  if (segment.freeze) list.push(["freeze", "Freeze"]);
  if (segment.denoise) list.push(["denoise", "Noise reduction"]);
  if (segment.stabilize) list.push(["stab", "Stabilized"]);
  if (segment.voiceEffect) list.push(["voice", "Voice effect"]);
  if (material?.extractedFrom) list.push(["extracted", "Extracted"]);
  if (groupNumber) list.push(["group", `Group ${groupNumber}`]);
  return list;
}

export function Clip({ segment, material, track, height, zoom, selected, groupNumber, left, drag, next, onDown, onEdge, onMenu, onOpen }) {
  const kind = material?.kind || track.kind;
  const width = Math.max(3, (segment.duration / US) * zoom - 1);
  const media = kind === "video" || kind === "image" || kind === "compound";
  const hasSound = (kind === "audio" || (kind === "video" && material?.hasAudio !== false) || kind === "compound") && !segment.audioDetached && !segment.freeze;
  const header = media ? Math.min(HEADER, height) : kind === "audio" ? Math.min(16, height) : height;
  const waveHeight = kind === "audio" ? Math.max(0, height - header) : media && hasSound && height >= 44 ? WAVE : 0;
  const info = useEditor((s) => mediaFor(material, s.project.materials, s.mediaInfo).info);
  const materials = useEditor((s) => s.project.materials);
  const source = mediaFor(material, materials, {}).source;
  const timecode = formatTimecode(segment.duration, useEditor.getState().project.fps);

  const style = { left, width };
  if (drag) style.transform = `translate(${drag.dx}px, ${drag.dy}px)`;
  if (segment.color) style["--label"] = segment.color;

  const classes = ["tl-clip", `tl-k-${kind}`];
  if (selected) classes.push("sel");
  if (drag) classes.push("ghost");
  if (segment.disabled) classes.push("off");
  if (segment.color) classes.push("labelled");
  if (!material) classes.push("missing");

  return (
    <div className={classes.join(" ")} style={style} data-segment={segment.id}
      onPointerDown={(e) => onDown(e, segment)} onContextMenu={(e) => onMenu(e, segment)} onDoubleClick={() => onOpen(segment)}>
      <div className="tl-clip-body">
        <div className="tl-clip-head" style={{ height: header }}>
          {!media && kind !== "audio" && <TIcon name={track.kind} size={12} />}
          {kind === "audio" && <TIcon name="audio" size={11} />}
          {kind === "compound" && <TIcon name="compound" size={11} />}
          {segment.linkId && <TIcon name="link" size={11} />}
          {badges(segment, material, groupNumber).map(([id, text]) => <span key={id} className="tl-badge">{text}</span>)}
          <span className="tl-clip-name">{clipName(segment, material)}</span>
          {(media || kind === "audio") && <span className="tl-clip-time">{timecode}</span>}
        </div>
        {media && height > header && (
          <Filmstrip segment={segment} material={source} info={info} width={width} height={height - header - waveHeight} />
        )}
        {waveHeight > 0 && <Waveform segment={segment} info={info} width={width} height={waveHeight} muted={track.muted || segment.volume === 0} />}
      </div>
      {(kind === "audio" || kind === "video") && segment.animations?.in?.id && <span className="tl-anim in" style={{ width: (segment.animations.in.duration / US) * zoom }} />}
      {kind === "text" && segment.animations?.in?.id && <span className="tl-anim in" style={{ width: (segment.animations.in.duration / US) * zoom }} />}
      {(kind === "video" || kind === "text") && segment.animations?.out?.id && <span className="tl-anim out" style={{ width: (segment.animations.out.duration / US) * zoom }} />}
      {(segment.beats?.length > 0) && (
        <div className="tl-beats">{segment.beats.map((b) => <i key={b} style={{ left: (b / US) * zoom }} />)}</div>
      )}
      {waveHeight > 0 && hasSound && <Sound segment={segment} track={track} width={width} height={waveHeight} zoom={zoom} />}
      {keyTimes(segment.keyframes).map((t) => (
        <span key={t} className="tl-keyflag" style={{ left: (t / US) * zoom }} title={formatTimecode(segment.start + t, 30)}
          onPointerDown={(e) => dragKeys(e, segment, null, t, zoom)} onContextMenu={(e) => openKeyMenu(e, segment.id, null, t)}>
          <TIcon name="diamond" size={11} fill />
        </span>
      ))}
      {segment.disabled && <div className="tl-veil" />}
      {!track.locked && (
        <>
          <div className="tl-grip l" onPointerDown={(e) => onEdge(e, segment, "left")} />
          <div className="tl-grip r" onPointerDown={(e) => onEdge(e, segment, "right")} />
        </>
      )}
      {track.main && segment.transition && next && (
        <button className="tl-transition" title={`Transition: ${segment.transition.id}`}
          style={{ width: Math.max(12, (Math.min(segment.transition.duration, segment.duration / 2, next.duration / 2) / US) * zoom) }}
          onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            useEditor.setState({ selection: [segment.id], inspectorTab: "transition", leftTab: "transitions" });
          }}>
          {(segment.transition.duration / US) * zoom >= 20 && <svg width="18" height="18" viewBox="0 0 18 18"><path d="M3 4l6 5-6 5z M15 4l-6 5 6 5z" fill="currentColor" /></svg>}
        </button>
      )}
    </div>
  );
}

function Filmstrip({ segment, material, info, width, height }) {
  const list = info?.thumbnails || [];
  if (!list.length || !material) return <div className="tl-film" style={{ height }} />;
  const tile = Math.max(20, height * ((material.width || 16) / (material.height || 9)));
  const count = Math.min(200, Math.ceil(width / tile));
  const length = material.duration || 1;
  return (
    <div className="tl-film" style={{ height }}>
      {Array.from({ length: count }, (_, i) => {
        let index = 0;
        if (material.kind === "video") {
          const local = ((i * tile) / width) * segment.duration;
          const at = sourceTimeAt({ ...segment, start: 0 }, local);
          index = Math.min(list.length - 1, Math.max(0, Math.floor((at / length) * list.length)));
        }
        return <img key={i} src={list[index]} style={{ width: tile }} alt="" draggable={false} />;
      })}
    </div>
  );
}

function Waveform({ segment, info, width, height, muted }) {
  const ref = useRef(null);
  const waveform = info?.waveform;
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const w = Math.min(16000, Math.max(1, Math.round(width)));
    canvas.width = w;
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext("2d");
    if (!waveform?.peaks?.length) return;
    ctx.fillStyle = "#0E81B3";
    const gain = muted ? 0.3 : Math.min(2, segment.volume ?? 1);
    for (let x = 0; x < w; x += 2) {
      const local = (x / width) * segment.duration;
      const at = sourceTimeAt({ ...segment, start: 0 }, local) / US;
      const peak = waveform.peaks[Math.floor(at * waveform.peaksPerSecond)] || 0;
      const h = Math.max(1, Math.min(1, peak * gain) * canvas.height);
      ctx.fillRect(x, canvas.height - h, 1.5, h);
    }
  }, [waveform, width, height, muted, segment.sourceStart, segment.duration, segment.speed, segment.speedCurve, segment.volume, segment.reverse]);
  return <canvas ref={ref} className={`tl-wave ${muted ? "muted" : ""}`} style={{ height }} />;
}

// The volume line over the waveform (-60 to +20 dB) and the fade handles.
function Sound({ segment, track, width, height, zoom }) {
  const [tip, setTip] = useState(null); // { x, text }
  const db = toDb(segment.volume ?? 1);
  const y = ((20 - db) / 80) * (height - 2) + 1;
  const fadeIn = ((segment.fadeIn || 0) / US) * zoom;
  const fadeOut = ((segment.fadeOut || 0) / US) * zoom;

  const volume = (event) => {
    if (event.button !== 0 || track.locked) return;
    event.stopPropagation();
    const state = useEditor.getState();
    if (!state.selection.includes(segment.id)) state.select(segment.id);
    const base = state.project;
    const y0 = event.clientY;
    const x = event.clientX - event.currentTarget.closest(".tl-clip").getBoundingClientRect().left;
    dragPointer(
      (e) => {
        const next = Math.max(-60, Math.min(20, db - ((e.clientY - y0) / Math.max(1, height - 2)) * 80));
        const rounded = Math.round(next * 10) / 10;
        setTip({ x, text: rounded <= -60 ? "-∞dB" : `${rounded.toFixed(1)}dB` });
        useEditor.getState().commit(ops.updateSegment(base, segment.id, { volume: fromDb(rounded) }), { mergeKey: `vol:${segment.id}`, label: "Volume", base });
      },
      () => setTip(null),
    );
  };

  const fade = (event, edge) => {
    if (event.button !== 0 || track.locked) return;
    event.stopPropagation();
    const base = useEditor.getState().project;
    const key = edge === "in" ? "fadeIn" : "fadeOut";
    const x0 = event.clientX;
    const start = segment[key] || 0;
    const other = segment[edge === "in" ? "fadeOut" : "fadeIn"] || 0;
    dragPointer(
      (e) => {
        const dx = (edge === "in" ? e.clientX - x0 : x0 - e.clientX) / zoom;
        const value = Math.round(Math.max(0, Math.min(segment.duration - other, start + dx * US)));
        setTip({ x: edge === "in" ? (value / US) * zoom : width - (value / US) * zoom, text: `${(value / US).toFixed(1)}s` });
        useEditor.getState().commit(ops.updateSegment(base, segment.id, { [key]: value }), { mergeKey: `${key}:${segment.id}`, label: "Fade", base });
      },
      () => setTip(null),
    );
  };

  return (
    <div className="tl-sound" style={{ height }}>
      <svg width={width} height={height} preserveAspectRatio="none">
        {fadeIn > 0 && <path d={`M0 0H${fadeIn}Q${fadeIn * 0.3} ${height * 0.3} 0 ${height}Z`} />}
        {fadeOut > 0 && <path d={`M${width} 0H${width - fadeOut}Q${width - fadeOut * 0.3} ${height * 0.3} ${width} ${height}Z`} />}
      </svg>
      <div className="tl-volume" style={{ top: y - 3 }} onPointerDown={volume} title={`${db <= -60 ? "-∞" : db.toFixed(1)}dB`}><i /></div>
      <span className="tl-fade" style={{ left: fadeIn }} onPointerDown={(e) => fade(e, "in")} title="Fade in" />
      <span className="tl-fade" style={{ left: width - fadeOut }} onPointerDown={(e) => fade(e, "out")} title="Fade out" />
      {tip && <span className="tl-tip" style={{ left: tip.x }}>{tip.text}</span>}
    </div>
  );
}
