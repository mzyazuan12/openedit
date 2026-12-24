// The player panel: header and menu, the picture with its overlays, optional
// scopes, and the control bar.
//
// Optional props for other modules:
//   meter            component for the audio level meter in the control bar
//   overlay          component drawn over the picture, given { rect }
//   useOverlayActive hook: true while the overlay is editing (hides the box)

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { Player } from "../../engine/playback.js";
import { formatTimecode, projectDuration } from "../../engine/project.js";
import { previewUrl } from "../settings/effects.js";
import { getSettings } from "../settings/settingsStore.js";
import { previewQuality } from "../settings/defaults.js";
import { registry, getAnimation } from "../registry.js";
import { hub } from "../hub.js";
import { Popup } from "../player/Popup.jsx";
import { PlayerMenu, QUALITIES, RatioMenu, SafeMenu, ZoomControls } from "../player/Menus.jsx";
import { SafeArea, TransformBox, boxFor, dragMove } from "../player/Overlays.jsx";
import { FullscreenBar } from "../player/FullscreenBar.jsx";
import { FullIcon, MenuIcon, NextFrameIcon, PauseIcon, PlayIcon, PrevFrameIcon, SafeIcon, ZoomIcon } from "../player/icons.jsx";
import { canvasRect, clampPan, insideBox, snapZoom } from "../player/geometry.js";
import { exportRange } from "../export-ui/options.js";
import { Scopes, DEFAULT_SCOPES } from "../scopes/Scopes.jsx";
import { StillFrameDialog } from "../export-ui/StillFrameDialog.jsx";
import "../player/player.css";

const NEVER = () => false;
const PREFS = "openedit.player";
const RATIO_LABELS = { original: "Original", custom: "Custom", "5.8\"": "5.8-inch" };

function prefs() {
  try {
    return { quality: "full", scopesOn: false, scopes: DEFAULT_SCOPES, loop: false, ...JSON.parse(localStorage.getItem(PREFS) || "{}") };
  } catch {
    return { quality: "full", scopesOn: false, scopes: DEFAULT_SCOPES, loop: false };
  }
}

export function PlayerPane({ meter: Meter = null, overlay: Overlay = null, useOverlayActive = NEVER }) {
  const canvasRef = useRef(null);
  const boxRef = useRef(null);
  const project = useEditor((s) => s.project);
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  const selection = useEditor((s) => s.selection);
  const safeArea = useEditor((s) => s.safeArea);
  const range = useEditor((s) => s.range);
  const overlayActive = useOverlayActive();

  const [player, setPlayer] = useState(null);
  const [options, setOptions] = useState(prefs);
  const [view, setView] = useState({ width: 0, height: 0 });
  const [zoom, setZoomState] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [menu, setMenu] = useState(null); // which popup is open
  const [guides, setGuides] = useState(null);
  const [full, setFull] = useState(false);
  const [volume, setVolume] = useState(1);
  const [lag, setLag] = useState(null); // null | "mild" | "severe"
  const [still, setStill] = useState(null); // time of the frame to export

  const { quality, scopesOn, scopes, loop } = options;
  const option = (patch) => setOptions((o) => ({ ...o, ...patch }));
  useEffect(() => {
    try {
      localStorage.setItem(PREFS, JSON.stringify(options));
    } catch {
      // Not remembering player options is harmless.
    }
  }, [options]);

  const duration = projectDuration(project);
  const rect = view.width > 0 && view.height > 0 ? canvasRect(view.width, view.height, project.canvas, zoom, pan) : null;

  useEffect(() => {
    const instance = new Player(canvasRef.current, { registry, urlFor: previewUrl, getAnimation, preserveDrawingBuffer: true });
    hub.player = instance;
    let last = 0;
    const off = instance.on((event) => {
      if (event.type === "time") {
        const now = performance.now();
        if (!instance.playing || now - last > 33) {
          last = now;
          useEditor.setState({ time: event.time });
        }
      }
      // Time updates are throttled while playing, so settle it on pause.
      if (event.type === "state") useEditor.setState(event.playing ? { playing: true } : { playing: false, time: instance.time });
    });
    window.__openeditSnapshot = () => {
      try {
        return instance.snapshot("image/jpeg", 0.7);
      } catch {
        return null;
      }
    };
    setPlayer(instance);
    return () => {
      off();
      instance.dispose();
      hub.player = null;
      window.__openeditSnapshot = null;
    };
  }, []);

  useEffect(() => {
    player?.setProject(project);
  }, [player, project]);

  // Seeks requested from elsewhere (timeline clicks) reach the player here.
  useEffect(() => {
    if (player && !player.playing && Math.abs(player.time - time) > 1) player.seek(time);
  }, [player, time]);

  useEffect(() => {
    // The marked range (either end may be unset), else the whole timeline.
    player?.setLoop(loop ? exportRange(range, duration) : null);
  }, [player, loop, range, duration]);

  useEffect(() => {
    player?.setVolume(volume);
  }, [player, volume]);

  // Late frames while playing show as a dot beside the title.
  useEffect(() => {
    if (!player) return undefined;
    let previous = 0;
    let samples = [];
    return player.on((event) => {
      if (event.type === "state" && !event.playing) {
        previous = 0;
        samples = [];
        setLag(null);
      }
      if (event.type !== "rendered" || !event.playing) return;
      const now = performance.now();
      const frame = 1000 / (player.project?.fps || 30);
      if (previous) samples.push([now, now - previous > frame * 1.5]);
      previous = now;
      samples = samples.filter(([t]) => now - t < 2000);
      if (samples.length < 10) return;
      const late = samples.filter(([, isLate]) => isLate).length / samples.length;
      setLag(late > 0.2 ? "severe" : late > 0.05 ? "mild" : null);
    });
  }, [player]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const measure = () => setView({ width: box.clientWidth, height: box.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    measure();
    return () => observer.disconnect();
  }, []);

  // Render at the size shown (times the chosen quality), never above the project's own.
  const limit = { half: 0.5, quarter: 0.25 }[previewQuality(getSettings())] ?? 1; // Settings > Optimization
  const scale = Math.min(limit, QUALITIES.find(([id]) => id === quality)?.[2] ?? 1);
  useEffect(() => {
    if (!player || !rect) return;
    const dpr = window.devicePixelRatio || 1;
    player.setPreviewSize(Math.min(4096, rect.width * dpr) * scale, Math.min(4096, rect.height * dpr) * scale);
  }, [player, rect?.width, rect?.height, scale, project.canvas.width, project.canvas.height]);

  const setZoom = useCallback((value) => {
    setZoomState(value);
    if (value <= 1) setPan({ x: 0, y: 0 });
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const toggleMenu = (name) => setMenu((m) => (m === name ? null : name));

  // Alt+Shift+= / - / Z zoom the player.
  useEffect(() => {
    const key = (e) => {
      if (!e.altKey || !e.shiftKey || e.metaKey || e.ctrlKey) return;
      if (e.target.closest?.("input, textarea, [contenteditable=true]")) return;
      if (e.code === "Equal") setZoomState((z) => snapZoom(z * 100 + 10));
      else if (e.code === "Minus") setZoomState((z) => snapZoom(z * 100 - 10));
      else if (e.code === "KeyZ") setZoom(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [setZoom]);

  // Pinch or modifier-wheel zooms; a plain wheel pans a zoomed picture.
  const live = useRef({});
  live.current = { zoom, rect, view };
  useEffect(() => {
    const box = boxRef.current;
    const wheel = (e) => {
      const { zoom: z, rect: r, view: v } = live.current;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom(Math.max(0.5, Math.min(4, z * Math.exp(-e.deltaY * 0.01))));
      } else if (r && (r.width > v.width || r.height > v.height)) {
        e.preventDefault();
        setPan((p) => clampPan({ x: p.x - e.deltaX, y: p.y - e.deltaY }, v.width, v.height, r.width, r.height));
      }
    };
    box.addEventListener("wheel", wheel, { passive: false });
    return () => box.removeEventListener("wheel", wheel);
  }, [setZoom]);

  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === boxRef.current);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else boxRef.current?.requestFullscreen?.();
  };

  // Middle drag pans; a click on the picture selects the clip under it.
  const pointerDown = (event) => {
    if (!rect) return;
    if (event.button === 1) {
      event.preventDefault();
      const from = { x: event.clientX, y: event.clientY, pan };
      const move = (e) => setPan(clampPan({ x: from.pan.x + e.clientX - from.x, y: from.pan.y + e.clientY - from.y }, view.width, view.height, rect.width, rect.height));
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      return;
    }
    if (event.button !== 0 || full || overlayActive || !player) return;
    const outer = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - outer.left;
    const y = event.clientY - outer.top;
    const state = useEditor.getState();
    const layers = player.lastFrame?.layers || [];
    for (let i = layers.length - 1; i >= 0; i -= 1) {
      const id = layers[i].segment?.id;
      const found = id && boxFor(state.project, id, state.time, rect);
      if (!found || found.track.locked || !insideBox(found.box, x, y)) continue;
      event.preventDefault();
      if (!state.selection.includes(id)) useEditor.setState({ selection: [id] });
      dragMove(event.nativeEvent, id, rect, setGuides);
      return;
    }
    if (state.selection.length) useEditor.setState({ selection: [] });
  };

  const zoomed = rect && (rect.width > view.width + 0.5 || rect.height > view.height + 0.5);
  const ratio = project.canvas.ratio;

  return (
    <div className="ply-pane">
      <div className="ply-header">
        {lag && <span className={`ply-status ${lag}`} title={lag === "severe" ? "Video lags a lot" : "There are dropped frames"} />}
        <span className={lag ? `ply-name ${lag}` : "ply-name"}>Player</span>
        <span className="ply-grow" />
        <Popup open={menu === "player"} onClose={closeMenu} className="down right"
          trigger={<button className={`ply-menubtn ${menu === "player" ? "on" : ""}`} title="Player menu" onClick={() => toggleMenu("player")}><MenuIcon /></button>}>
          <PlayerMenu quality={quality} setQuality={(q) => option({ quality: q })} scopesOn={scopesOn} setScopesOn={(v) => option({ scopesOn: v })}
            scopes={scopes} setScopes={(v) => option({ scopes: v })} loop={loop} setLoop={(v) => option({ loop: v })}
            onStill={() => { player?.pause(); setStill(useEditor.getState().time); }} hasMedia={duration > 0} close={closeMenu} />
        </Popup>
      </div>

      <div className="ply-body">
        <div className={`player ply-view ${full ? "full" : ""}`} ref={boxRef} onPointerDown={pointerDown} onDoubleClick={toggleFull}>
          <canvas ref={canvasRef} className="ply-frame" width={16} height={9} style={rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : undefined} />
          {rect && !full && !overlayActive && !playing && selection.length === 1 && <TransformBox key={selection[0]} rect={rect} segmentId={selection[0]} onGuides={setGuides} />}
          {guides?.x != null && <div className="ply-guide v" style={{ left: guides.x }} />}
          {guides?.y != null && <div className="ply-guide h" style={{ top: guides.y }} />}
          {rect && safeArea !== "none" && <SafeArea rect={rect} kind={safeArea} />}
          {rect && Overlay && !full && <Overlay rect={rect} />}
          {zoomed && <MiniMap player={player} rect={rect} view={view} canvas={project.canvas} onPan={setPan} />}
          {full && player && <FullscreenBar player={player} duration={duration} fps={project.fps} volume={volume} setVolume={setVolume} onExit={toggleFull} />}
        </div>

        {scopesOn && <Scopes player={player} shown={scopes} />}

        <div className="ply-controls">
          <div className="ply-bar">
            <div className="ply-side-a">
              <span className="ply-time"><b>{formatTimecode(time, project.fps)}</b><i>/</i>{formatTimecode(duration, project.fps)}</span>
              {Meter && <span className="ply-meter"><Meter width={22} height={16} /></span>}
            </div>
            <div className="ply-transport">
              <button title="Previous frame (Left arrow)" disabled={!duration} onClick={() => player?.step(-1)}><PrevFrameIcon size={14} /></button>
              <button className="ply-play" title="Play/Pause (Space)" disabled={!duration} onClick={() => player?.toggle()}>{playing ? <PauseIcon /> : <PlayIcon />}</button>
              <button title="Next frame (Right arrow)" disabled={!duration} onClick={() => player?.step(1)}><NextFrameIcon size={14} /></button>
            </div>
            <div className="ply-side-b">
              <Popup open={menu === "safe"} onClose={closeMenu} className="up right safe"
                trigger={<button className={`ply-icon ${safeArea !== "none" ? "on" : ""}`} title="Social media preview" onClick={() => toggleMenu("safe")}><SafeIcon /></button>}>
                <SafeMenu canvas={project.canvas} />
              </Popup>
              <Popup open={menu === "quality"} onClose={closeMenu} className="up right quality"
                trigger={<button className="ply-chip" title="Playback quality" onClick={() => toggleMenu("quality")}>{QUALITIES.find(([id]) => id === quality)?.[1]}</button>}>
                {QUALITIES.map(([id, label]) => (
                  <button type="button" key={id} className={`ply-row ${quality === id ? "on" : ""}`} onClick={() => { option({ quality: id }); closeMenu(); }}>
                    <span className="ply-tick">{quality === id ? "•" : ""}</span><span className="ply-label">{label}</span>
                  </button>
                ))}
              </Popup>
              <Popup open={menu === "zoom"} onClose={closeMenu} className="up right zoom"
                trigger={<button className={`ply-icon big ${zoom !== 1 ? "on" : ""}`} title="Zoom" onClick={() => toggleMenu("zoom")}><ZoomIcon /></button>}>
                <ZoomControls zoom={zoom} setZoom={setZoom} />
              </Popup>
              <Popup open={menu === "ratio"} onClose={closeMenu} className="up right ratio"
                trigger={<button className="ply-chip" title="Aspect ratio" onClick={() => toggleMenu("ratio")}>{ratio && ratio !== "original" ? RATIO_LABELS[ratio] || ratio : "Ratio"}</button>}>
                <RatioMenu project={project} close={closeMenu} />
              </Popup>
              <span className="ply-divider" />
              <button className="ply-icon small" title="Full screen" onClick={toggleFull}><FullIcon size={14} /></button>
            </div>
          </div>
        </div>
      </div>
      {still != null && <StillFrameDialog project={project} time={still} onClose={() => setStill(null)} />}
    </div>
  );
}

// Shown while the picture is larger than the viewport; drag to pan.
function MiniMap({ player, rect, view, canvas, onPan }) {
  const ref = useRef(null);
  const width = 120;
  const height = Math.max(20, Math.min(120, (width * canvas.height) / canvas.width));
  useEffect(() => {
    if (!player) return undefined;
    const draw = () => {
      const context = ref.current?.getContext("2d");
      const source = player.compositor.gl.canvas;
      if (context && source.width) context.drawImage(source, 0, 0, context.canvas.width, context.canvas.height);
    };
    draw();
    return player.on((event) => event.type === "rendered" && draw());
  }, [player, height]);

  // The part of the picture that is visible, as fractions of the picture.
  const shown = {
    left: Math.max(0, -rect.left / rect.width),
    top: Math.max(0, -rect.top / rect.height),
    width: Math.min(1, view.width / rect.width),
    height: Math.min(1, view.height / rect.height),
  };
  const drag = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const move = (e) => {
      const u = (e.clientX - box.left) / box.width;
      const v = (e.clientY - box.top) / box.height;
      onPan(clampPan({ x: (0.5 - u) * rect.width, y: (0.5 - v) * rect.height }, view.width, view.height, rect.width, rect.height));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    move(event);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const pc = (v) => `${v * 100}%`;
  return (
    <div className="ply-mini" style={{ width, height }} onPointerDown={drag} onDoubleClick={(e) => e.stopPropagation()}>
      <canvas ref={ref} width={width * 2} height={Math.round(height * 2)} />
      <div style={{ left: pc(shown.left), top: pc(shown.top), width: pc(shown.width), height: pc(shown.height) }} />
    </div>
  );
}
