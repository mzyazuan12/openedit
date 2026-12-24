// "Export still frame(s)": the frame under the playhead as a PNG or JPEG at
// full output size, rendered by the export engine.

import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { Combo } from "./Combo.jsx";
import { useModalKeys } from "./useModalKeys.js";
import { renderStill, canvasBytes } from "./still.js";
import { download } from "./queue.js";
import { formatTimecode } from "../../engine/project.js";
import { RESOLUTIONS, fileName, joinPath, outputSize } from "./options.js";
import "./export.css";

const FORMATS = [["png", "PNG"], ["jpg", "JPEG"]];

export function StillFrameDialog({ project, time, onClose }) {
  const [name, setName] = useState(() => `${fileName(project.name).slice(0, 38)}_${formatTimecode(time, project.fps).replace(/:/g, "-")}`);
  const [folder, setFolder] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("openedit.export") || "{}").folder || "";
    } catch {
      return "";
    }
  });
  const [res, setRes] = useState(() => Math.min(project.canvas.width, project.canvas.height));
  const [format, setFormat] = useState("png");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  useModalKeys(onClose);

  useEffect(() => {
    if (!folder) bridge.app?.paths?.().then((p) => setFolder((f) => f || p.videos));
  }, [folder]);

  useEffect(() => {
    let live = true;
    const k = Math.min(600 / project.canvas.width, 400 / project.canvas.height, 1);
    renderStill(project, time, project.canvas.width * k, project.canvas.height * k)
      .then((canvas) => live && setPreview(canvas.toDataURL("image/jpeg", 0.85)))
      .catch((error) => useEditor.getState().showToast(error.message));
    return () => {
      live = false;
    };
  }, [project, time]);

  const own = Math.min(project.canvas.width, project.canvas.height);
  const resolutions = [...RESOLUTIONS.map(([l, v]) => [v, l]), ...(RESOLUTIONS.some(([, v]) => v === own) ? [] : [[own, `${project.canvas.width} × ${project.canvas.height}`]])].sort((a, b) => a[0] - b[0]);

  const chooseFolder = async () => {
    const picked = await bridge.xport?.chooseFolder?.({ defaultPath: folder });
    if (picked) setFolder(picked);
  };

  const save = async () => {
    setBusy(true);
    try {
      const [width, height] = outputSize(project.canvas, res);
      const canvas = await renderStill(project, time, width, height);
      const bytes = await canvasBytes(canvas, format === "png" ? "image/png" : "image/jpeg");
      const file = `${fileName(name)}.${format}`;
      let written = file;
      if (bridge.xport?.writeImage) written = await bridge.xport.writeImage(joinPath(folder, file), bytes);
      else download(file, new Blob([bytes]));
      useEditor.getState().showToast(`Saved ${written}`);
      onClose();
    } catch (error) {
      useEditor.getState().showToast(`Couldn't export: ${error.message}`);
      setBusy(false);
    }
  };

  return (
    <div className="xp-bg" onKeyDown={(e) => e.stopPropagation()}>
      <div className="xp-win xp-still" role="dialog" aria-label="Export still frame(s)">
        <div className="xp-title">
          Export still frame(s)
          <button className="xp-x" title="Close" onClick={onClose}>
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M5 5l10 10M15 5L5 15" /></svg>
          </button>
        </div>
        <div className="xp-still-prev">{preview && <img src={preview} alt="" />}</div>
        <div className="xp-still-body">
          <div className="xp-row">
            <label>Name</label>
            <input className="xp-field" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="xp-row">
            <label>Export to</label>
            <div className="xp-path" title={folder}>{"\u200e"}{folder}</div>
            <button className="xp-folder" title="Select exporting path" disabled={!bridge.xport?.chooseFolder} onClick={chooseFolder}>
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 5h5l2 2h7v9H3z" /></svg>
            </button>
          </div>
          <div className="xp-row">
            <label>Resolution</label>
            <Combo label="Resolution" width={156} visible={6} value={res} options={resolutions} onChange={setRes} />
          </div>
          <div className="xp-row">
            <label>Format</label>
            <Combo label="Format" width={156} value={format} options={FORMATS} onChange={setFormat} />
          </div>
        </div>
        <div className="xp-still-foot">
          <button className="xp-btn" onClick={onClose}>Cancel</button>
          <button className="xp-btn primary" disabled={busy || !folder} onClick={save}>Export</button>
        </div>
      </div>
    </div>
  );
}
