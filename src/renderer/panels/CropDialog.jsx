// Crop: drag a rectangle over the clip's frame, optionally locked to a ratio.

import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { mediaUrl } from "../bridge.js";
import { Icon } from "../components/Icon.jsx";
import { findSegment } from "../../engine/project.js";
import { sourceTimeAt } from "../../engine/resolve.js";

const RATIOS = [["free", "Free", null], ["16:9", "16:9", 16 / 9], ["9:16", "9:16", 9 / 16], ["1:1", "1:1", 1], ["4:3", "4:3", 4 / 3], ["3:4", "3:4", 3 / 4], ["2.35:1", "2.35:1", 2.35]];

export function CropDialog({ segmentId }) {
  const project = useEditor((s) => s.project);
  const time = useEditor((s) => s.time);
  const found = findSegment(project, segmentId);
  const close = () => useEditor.setState({ dialogs: {} });
  const material = found && project.materials[found.segment.materialId];
  const [crop, setCrop] = useState(found?.segment.crop || { x: 0, y: 0, w: 1, h: 1 });
  const [ratio, setRatio] = useState("free");
  const boxRef = useRef(null);
  const mediaRef = useRef(null);

  useEffect(() => {
    const el = mediaRef.current;
    if (el && material?.kind === "video" && found) {
      const t = Math.min(Math.max(time, found.segment.start), found.segment.start + found.segment.duration - 1);
      el.currentTime = sourceTimeAt(found.segment, t) / 1e6;
    }
  }, []);

  if (!found || !material) return null;
  const aspect = (material.width || 16) / (material.height || 9);

  const setRatioLock = (id) => {
    setRatio(id);
    const r = RATIOS.find((x) => x[0] === id)[2];
    if (!r) return;
    // Largest centred rectangle of that ratio.
    const target = r / aspect; // w/h in normalised units
    let w = 1;
    let h = w / target;
    if (h > 1) {
      h = 1;
      w = h * target;
    }
    setCrop({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  };

  const drag = (mode) => (event) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = boxRef.current.getBoundingClientRect();
    const start = { ...crop };
    const x0 = event.clientX;
    const y0 = event.clientY;
    const lock = RATIOS.find((x) => x[0] === ratio)[2];
    const move = (e) => {
      const dx = (e.clientX - x0) / rect.width;
      const dy = (e.clientY - y0) / rect.height;
      let { x, y, w, h } = start;
      if (mode === "move") {
        x = Math.min(1 - w, Math.max(0, x + dx));
        y = Math.min(1 - h, Math.max(0, y + dy));
      } else {
        if (mode.includes("l")) { x = Math.min(start.x + start.w - 0.05, Math.max(0, start.x + dx)); w = start.x + start.w - x; }
        if (mode.includes("r")) w = Math.min(1 - x, Math.max(0.05, start.w + dx));
        if (mode.includes("t")) { y = Math.min(start.y + start.h - 0.05, Math.max(0, start.y + dy)); h = start.y + start.h - y; }
        if (mode.includes("b")) h = Math.min(1 - y, Math.max(0.05, start.h + dy));
        if (lock) {
          const target = lock / aspect;
          h = Math.min(1 - y, w / target);
          w = h * target;
        }
      }
      setCrop({ x, y, w, h });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const apply = () => {
    useEditor.getState().update(segmentId, { crop });
    close();
  };

  const maxW = 640;
  const w = aspect >= 1 ? maxW : 420 * aspect;
  const h = w / aspect;
  const pct = (v) => `${v * 100}%`;
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" style={{ width: Math.max(560, w + 40) }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">Crop<button className="iconbtn" onClick={close}><Icon name="close" /></button></div>
        <div className="modal-b" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          <div ref={boxRef} style={{ position: "relative", width: w, height: h, background: "#000" }}>
            {material.kind === "video" ? (
              <video ref={mediaRef} src={mediaUrl(material)} muted style={{ width: "100%", height: "100%", display: "block" }} />
            ) : (
              <img src={mediaUrl(material)} alt="" style={{ width: "100%", height: "100%", display: "block" }} />
            )}
            <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.55)", clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${pct(crop.x)} ${pct(crop.y)}, ${pct(crop.x)} ${pct(crop.y + crop.h)}, ${pct(crop.x + crop.w)} ${pct(crop.y + crop.h)}, ${pct(crop.x + crop.w)} ${pct(crop.y)}, ${pct(crop.x)} ${pct(crop.y)})` }} />
            <div onPointerDown={drag("move")} style={{ position: "absolute", left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h), border: "1px solid white", cursor: "move",
              backgroundImage: "linear-gradient(rgba(255,255,255,0.25) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.25) 1px, transparent 1px)", backgroundSize: "33.33% 33.33%" }}>
              {["tl", "tr", "bl", "br", "t", "b", "l", "r"].map((m) => (
                <div key={m} onPointerDown={drag(m)} style={{
                  position: "absolute", width: 12, height: 12, background: "white", borderRadius: 2,
                  left: m.includes("l") ? -6 : m.includes("r") ? "calc(100% - 6px)" : "calc(50% - 6px)",
                  top: m.includes("t") ? -6 : m.includes("b") ? "calc(100% - 6px)" : "calc(50% - 6px)",
                  cursor: m === "t" || m === "b" ? "ns-resize" : m === "l" || m === "r" ? "ew-resize" : m === "tl" || m === "br" ? "nwse-resize" : "nesw-resize",
                }} />
              ))}
            </div>
          </div>
          <div className="chips">
            {RATIOS.map(([id, label]) => <button key={id} className={`chip ${ratio === id ? "on" : ""}`} onClick={() => setRatioLock(id)}>{label}</button>)}
          </div>
        </div>
        <div className="modal-f">
          <button className="btn" onClick={() => { setCrop({ x: 0, y: 0, w: 1, h: 1 }); setRatio("free"); }}>Reset</button>
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" onClick={apply}>Confirm</button>
        </div>
      </div>
    </div>
  );
}

// Cover: pick the frame at the playhead as the project's cover.
export function CoverDialog() {
  const close = () => useEditor.setState({ dialogs: {} });
  const snap = typeof window.__openeditSnapshot === "function" ? window.__openeditSnapshot() : null;
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" style={{ width: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">Cover<button className="iconbtn" onClick={close}><Icon name="close" /></button></div>
        <div className="modal-b">
          <div style={{ color: "var(--text-2)", marginBottom: 10 }}>Move the playhead to the frame you want, then set it as the cover.</div>
          {snap && <img src={snap} alt="" style={{ width: "100%", borderRadius: 8 }} />}
        </div>
        <div className="modal-f">
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" onClick={() => {
            const s = useEditor.getState();
            s.commit({ ...s.project, cover: { time: s.time } }, { label: "Set cover" });
            s.saveNow();
            close();
          }}>Set as cover</button>
        </div>
      </div>
    </div>
  );
}
