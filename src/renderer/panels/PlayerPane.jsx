import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { Icon } from "../components/Icon.jsx";
import { Player } from "../../engine/playback.js";
import { RATIOS, formatTimecode, projectDuration, findSegment } from "../../engine/project.js";
import { renderText } from "../../engine/text.js";
import { mediaUrl } from "../bridge.js";
import { registry, getAnimation } from "../registry.js";
import { hub } from "../hub.js";
import * as ops from "../../engine/ops.js";

export function PlayerPane() {
  const canvasRef = useRef(null);
  const boxRef = useRef(null);
  const project = useEditor((s) => s.project);
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  const selection = useEditor((s) => s.selection);
  const safeArea = useEditor((s) => s.safeArea);
  const [quality, setQuality] = useState("auto");
  const [rect, setRect] = useState(null); // canvas rect inside the box, CSS px

  useEffect(() => {
    const player = new Player(canvasRef.current, { registry, urlFor: mediaUrl, getAnimation, preserveDrawingBuffer: true });
    hub.player = player;
    let last = 0;
    const off = player.on((event) => {
      if (event.type === "time") {
        const now = performance.now();
        if (!player.playing || now - last > 33) {
          last = now;
          useEditor.setState({ time: event.time });
        }
      }
      if (event.type === "state") useEditor.setState({ playing: event.playing });
    });
    window.__openeditSnapshot = () => {
      try {
        return player.snapshot("image/jpeg", 0.7);
      } catch {
        return null;
      }
    };
    return () => {
      off();
      player.dispose();
      hub.player = null;
      window.__openeditSnapshot = null;
    };
  }, []);

  useEffect(() => {
    hub.player?.setProject(project);
    layout();
  }, [project]);

  // Seeks requested from elsewhere (timeline clicks) reach the player here.
  useEffect(() => {
    const player = hub.player;
    if (player && !player.playing && Math.abs(player.time - time) > 1) player.seek(time);
  }, [time]);

  const layout = () => {
    const box = boxRef.current;
    const player = hub.player;
    if (!box || !player) return;
    const { width: bw, height: bh } = box.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const cap = quality === "full" ? 4096 : quality === "quarter" ? 540 : quality === "half" ? 1080 : 1600;
    const pw = project.canvas.width;
    const ph = project.canvas.height;
    const fit = Math.min(bw / pw, bh / ph);
    const cssW = Math.max(2, pw * fit);
    const cssH = Math.max(2, ph * fit);
    player.setPreviewSize(Math.min(cssW * dpr, cap), Math.min(cssH * dpr, cap * (ph / pw)));
    const canvas = canvasRef.current;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    setRect({ left: (bw - cssW) / 2, top: (bh - cssH) / 2, width: cssW, height: cssH });
  };

  useEffect(() => {
    const observer = new ResizeObserver(layout);
    observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, [project.canvas.width, project.canvas.height, quality]);

  const duration = projectDuration(project);
  const setRatio = (ratio) => {
    if (ratio === "original") {
      // The first clip's own size.
      const first = project.tracks.find((t) => t.main)?.segments[0];
      const m = first && project.materials[first.materialId];
      if (!m?.width) return;
      const even = (v) => Math.round(v / 2) * 2;
      useEditor.getState().commit(ops.setCanvas(project, { ratio: "original", width: even(m.width), height: even(m.height) }), { label: "Ratio" });
      return;
    }
    const [width, height] = RATIOS[ratio];
    useEditor.getState().commit(ops.setCanvas(project, { ratio, width, height }), { label: "Ratio" });
  };

  return (
    <div className="pane">
      <div className="pane-title">
        Player<span className="grow" />
        <span className="pbtn" title="Player settings: safe area for social media">
          <Icon name="menu" size={14} />
          <select value={safeArea} onChange={(e) => useEditor.setState({ safeArea: e.target.value })}>
            <option value="none">Safe area: None</option>
            <option value="tiktok">Safe area: TikTok</option>
            <option value="reels">Safe area: Instagram Reels</option>
            <option value="shorts">Safe area: YouTube Shorts</option>
          </select>
        </span>
      </div>
      <div className="player" ref={boxRef} onDoubleClick={() => boxRef.current?.requestFullscreen?.()}>
        <canvas ref={canvasRef} width={16} height={9} style={{ visibility: duration > 0 ? "visible" : "hidden" }} />
        {rect && selection.length === 1 && <TransformBox rect={rect} segmentId={selection[0]} />}
        {rect && safeArea !== "none" && <SafeArea rect={rect} kind={safeArea} />}
      </div>
      <div className="player-bar">
        <div className="timecode"><b>{formatTimecode(time, project.fps)}</b> / {formatTimecode(duration, project.fps)}</div>
        <button className="play" onClick={() => hub.player?.toggle()} title="Play (Space)"><Icon name={playing ? "pause" : "play"} size={16} /></button>
        <div className="right">
          <span className="boxbtn" title="Playback quality (does not affect export)">
            {{ auto: "Auto", full: "Full", half: "1/2", quarter: "1/4" }[quality]}
            <select value={quality} onChange={(e) => setQuality(e.target.value)}>
              <option value="auto">Auto</option>
              <option value="full">Full</option>
              <option value="half">1/2</option>
              <option value="quarter">1/4</option>
            </select>
          </span>
          <button className="pbtn" title="Fit preview" onClick={layout}><Icon name="fit" size={14} /></button>
          <span className="boxbtn" title="Ratio">
            Ratio
            <select value={project.canvas.ratio} onChange={(e) => setRatio(e.target.value)}>
              <option value="original">Original</option>
              <optgroup label="Landscape">{["16:9", "4:3", "2.35:1", "21:9", "1.85:1", "2:1"].map((r) => <option key={r} value={r}>{r}</option>)}</optgroup>
              <optgroup label="Portrait">{["9:16", "3:4", "5.8\"", "4:5"].map((r) => <option key={r} value={r}>{r}</option>)}</optgroup>
              <optgroup label="Square"><option value="1:1">1:1</option></optgroup>
            </select>
          </span>
          <button className="pbtn" title="Full screen" onClick={() => boxRef.current?.requestFullscreen?.()}><Icon name="fullscreen" size={14} /></button>
        </div>
      </div>
    </div>
  );
}

// Move, scale and rotate the selected visual clip directly on the player.
function TransformBox({ rect, segmentId }) {
  const project = useEditor((s) => s.project);
  const time = useEditor((s) => s.time);
  const found = findSegment(project, segmentId);
  if (!found) return null;
  const { segment, track } = found;
  const material = project.materials[segment.materialId];
  if (!material || !segment.transform || track.kind === "audio") return null;
  if (time < segment.start || time >= segment.start + segment.duration) return null;

  const { width: pw, height: ph } = project.canvas;
  const k = rect.width / pw; // CSS px per project px
  let natural;
  let base;
  if (material.kind === "video" || material.kind === "image") {
    const w = (material.width || 16) * (segment.crop?.w || 1);
    const h = (material.height || 9) * (segment.crop?.h || 1);
    base = Math.min(pw / w, ph / h);
    natural = [w, h];
  } else {
    try {
      const r = renderText({ material, segment, local: time - segment.start, progress: 0 }, 1, { canvasWidth: pw, canvasHeight: ph });
      natural = r ? [r.width, r.height] : [200, 80];
    } catch {
      natural = [200, 80];
    }
    base = 1;
  }
  const t = segment.transform;
  const w = natural[0] * base * (t.scale ?? 1) * (t.scaleX ?? 1) * k;
  const h = natural[1] * base * (t.scale ?? 1) * (t.scaleY ?? 1) * k;
  const cx = rect.left + rect.width / 2 + (t.x || 0) * (rect.width / 2);
  const cy = rect.top + rect.height / 2 + (t.y || 0) * (rect.height / 2);

  const start = (mode) => (event) => {
    event.preventDefault();
    event.stopPropagation();
    const s = useEditor.getState();
    const x0 = event.clientX;
    const y0 = event.clientY;
    const t0 = { ...t };
    const box = event.currentTarget.closest(".player").getBoundingClientRect();
    const centre = [box.left + cx, box.top + cy];
    const d0 = Math.hypot(x0 - centre[0], y0 - centre[1]) || 1;
    const a0 = Math.atan2(y0 - centre[1], x0 - centre[0]);
    const move = (e) => {
      let patch;
      if (mode === "move") {
        let x = t0.x + ((e.clientX - x0) / rect.width) * 2;
        let y = t0.y + ((e.clientY - y0) / rect.height) * 2;
        if (Math.abs(x) < 0.02) x = 0; // snap to centre
        if (Math.abs(y) < 0.02) y = 0;
        patch = { transform: { x, y } };
      } else if (mode === "scale") {
        const d = Math.hypot(e.clientX - centre[0], e.clientY - centre[1]);
        patch = { transform: { scale: Math.max(0.05, Math.min(20, (t0.scale ?? 1) * (d / d0))) } };
      } else {
        const a = Math.atan2(e.clientY - centre[1], e.clientX - centre[0]);
        let r = (t0.rotation || 0) + ((a - a0) * 180) / Math.PI;
        const snapped = Math.round(r / 90) * 90;
        if (Math.abs(r - snapped) < 3) r = snapped;
        patch = { transform: { rotation: Math.round(r * 10) / 10 } };
      }
      s.update(segmentId, patch, `transform-${mode}`);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const style = { left: cx - w / 2, top: cy - h / 2, width: w, height: h, transform: `rotate(${t.rotation || 0}deg)` };
  return (
    <div className="player-overlay" style={{ inset: 0 }}>
      <div className="box" style={style} onPointerDown={start("move")}>
        {[[-5, -5], [w - 4, -5], [-5, h - 4], [w - 4, h - 4]].map(([x, y], i) => (
          <div key={i} className="handle" style={{ left: x, top: y, cursor: "nwse-resize" }} onPointerDown={start("scale")} />
        ))}
        <div className="handle" style={{ left: w / 2 - 5, top: -26, borderRadius: "50%", cursor: "grab" }} onPointerDown={start("rotate")} />
      </div>
    </div>
  );
}

// Social-media preview: shades where each app draws its own buttons and captions.
const SAFE = {
  tiktok: { top: 0.13, bottom: 0.2, right: 0.17, left: 0.05 },
  reels: { top: 0.12, bottom: 0.22, right: 0.15, left: 0.05 },
  shorts: { top: 0.1, bottom: 0.25, right: 0.18, left: 0.05 },
};

function SafeArea({ rect, kind }) {
  const m = SAFE[kind];
  if (!m) return null;
  const shade = "rgba(0,0,0,0.38)";
  return (
    <div className="player-overlay" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height, pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: `${m.top * 100}%`, background: shade }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: `${m.bottom * 100}%`, background: shade }} />
      <div style={{ position: "absolute", right: 0, top: `${m.top * 100}%`, bottom: `${m.bottom * 100}%`, width: `${m.right * 100}%`, background: shade }} />
      <div style={{ position: "absolute", left: `${m.left * 100}%`, right: `${m.right * 100}%`, top: `${m.top * 100}%`, bottom: `${m.bottom * 100}%`, border: "1px dashed rgba(255,255,255,0.5)" }} />
    </div>
  );
}
