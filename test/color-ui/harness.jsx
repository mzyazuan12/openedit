// Mounts the colour, mask, key and retouch panels with a real player, outside
// the app, for test/color-ui-check.cjs.

import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/renderer/styles/app.css";
import { useEditor } from "../../src/renderer/store.js";
import { hub } from "../../src/renderer/hub.js";
import { registry, getAnimation } from "../../src/renderer/registry.js";
import { mediaUrl } from "../../src/renderer/bridge.js";
import { Player } from "../../src/engine/playback.js";
import { createProject, createMaterial, findSegment } from "../../src/engine/project.js";
import * as ops from "../../src/engine/ops.js";
import * as color from "../../src/renderer/color/index.js";
import { setOverlay } from "../../src/renderer/color/overlayStore.js";

function picture(draw, w = 1280, h = 720) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d"), w, h);
  return canvas.toDataURL("image/png");
}
const scene = picture((c, w, h) => {
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#3a78c2");
  sky.addColorStop(1, "#d8b27a");
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#2f6f3a";
  c.fillRect(0, h * 0.7, w, h * 0.3);
  c.fillStyle = "#c8967d";
  c.beginPath();
  c.arc(w * 0.4, h * 0.5, h * 0.2, 0, 7);
  c.fill();
  c.fillStyle = "#c0303a";
  c.fillRect(w * 0.65, h * 0.35, w * 0.15, h * 0.35);
});
const green = picture((c, w, h) => {
  c.fillStyle = "#00b140";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#d07050";
  c.fillRect(w * 0.35, h * 0.2, w * 0.3, h * 0.6);
});

let project = createProject({ name: "check", fps: 30 });
const first = createMaterial("image", { name: "scene.png", url: scene, path: "scene.png", width: 1280, height: 720, duration: 5e6 });
const second = createMaterial("image", { name: "green.png", url: green, path: "green.png", width: 1280, height: 720, duration: 5e6 });
project = ops.addMaterial(ops.addMaterial(project, first), second);
const a = ops.addClip(project, first.id, { duration: 5e6 });
const b = ops.addClip(a.project, second.id, { duration: 5e6 });
useEditor.setState({ screen: "editor", project: b.project, selection: [a.segmentId], time: 1e6 });

function Stage() {
  const canvas = useRef(null);
  const [rect, setRect] = useState(null);
  const project = useEditor((s) => s.project);
  const time = useEditor((s) => s.time);
  useEffect(() => {
    const player = new Player(canvas.current, { registry, urlFor: mediaUrl, getAnimation, preserveDrawingBuffer: true, audio: false });
    hub.player = player;
    player.setProject(useEditor.getState().project);
    player.setPreviewSize(640, 360);
    canvas.current.style.width = "640px";
    canvas.current.style.height = "360px";
    player.seek(useEditor.getState().time);
    setRect({ left: 20, top: 60, width: 640, height: 360 });
    return () => player.dispose();
  }, []);
  useEffect(() => { hub.player?.setProject(project); }, [project]);
  useEffect(() => { if (hub.player && Math.abs(hub.player.time - time) > 1) hub.player.seek(time); }, [time]);
  return (
    <div className="player" style={{ position: "relative", width: 680, height: 480, display: "block", flex: "none" }}>
      <canvas ref={canvas} width="640" height="360" style={{ position: "absolute", left: 20, top: 60 }} />
      {rect && <color.PlayerOverlays rect={rect} />}
    </div>
  );
}

const PANELS = {
  adjust: (p) => <color.AdjustPanel {...p} />,
  mask: (p) => <color.MaskTab {...p} />,
  cutout: (p) => <color.ChromaSection {...p} />,
  retouch: (p) => <color.RetouchPanel {...p} />,
  video: (p) => (<><color.BlendGroup {...p} /><color.MotionBlurGroup {...p} /><color.CanvasGroup {...p} /></>),
};

function App() {
  const [name, setName] = useState("adjust");
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const found = findSegment(project, selection[0]);
  window.h.show = (next) => { setOverlay({ mask: null, eyedropper: null }); setName(next); };
  const props = found && { segment: found.segment, track: found.track, material: project.materials[found.segment.materialId], project };
  return (
    <div style={{ display: "flex", height: "100vh" }}>
      <Stage />
      <div className="pane" style={{ width: 372, flex: "none", display: "flex", flexDirection: "column" }}>
        <div className="ibody" id="panel">{props && <div key={name} style={{ display: "contents" }}>{PANELS[name](props)}</div>}</div>
      </div>
    </div>
  );
}

window.h = { useEditor, ids: [a.segmentId, b.segmentId], errors: [] };
window.addEventListener("error", (e) => window.h.errors.push(String(e.message)));
const originalError = console.error;
console.error = (...args) => { window.h.errors.push(args.map(String).join(" ").slice(0, 400)); originalError(...args); };
createRoot(document.getElementById("root")).render(<App />);
