// Saves the captions as SRT, VTT, LRC, TXT or ASS. Used by the caption list and
// by the export dialog.

import { useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { captionCues } from "../../engine/captions/model.js";
import { EXPORT_FORMATS, formatSubtitles } from "../../engine/subtitles.js";
import { Combo, Row } from "./controls.jsx";
import { familyOf } from "./fonts.js";

const ENCODINGS = [{ value: "utf-8", label: "UTF-8" }, { value: "utf-8-bom", label: "UTF-8 with BOM" }, { value: "utf-16le", label: "UTF-16 LE" }];

export function captionFile(project, format, { only = null, bilingual = true } = {}) {
  const cues = captionCues(project, { only, bilingual });
  const first = Object.values(project.materials).find((m) => m.caption)?.style || {};
  const content = formatSubtitles(cues, format, {
    width: project.canvas.width,
    height: project.canvas.height,
    font: familyOf(first.font),
    size: Math.round(((first.size || 48) * Math.min(project.canvas.width, project.canvas.height)) / 1080),
    color: first.color,
    outline: first.stroke?.color,
    bold: first.bold,
    italic: first.italic,
  });
  return { content, count: cues.length, name: `${(project.name || "captions").replace(/[\\/:*?"<>|]/g, "-")}.${format}` };
}

export async function saveCaptionFile({ name, content, encoding = "utf-8" }) {
  if (bridge.captions?.save) return bridge.captions.save({ name, content, encoding });
  // Without the desktop bridge, download the file.
  let data = content;
  if (encoding === "utf-8-bom") data = `\uFEFF${content}`;
  if (encoding === "utf-16le") data = new Uint16Array([0xfeff, ...Array.from({ length: content.length }, (_, i) => content.charCodeAt(i))]);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type: "text/plain" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  return { path: name };
}

export function ExportCaptions() {
  const project = useEditor((s) => s.project);
  const [format, setFormat] = useState("srt");
  const [encoding, setEncoding] = useState("utf-8");
  const count = captionCues(project).length;
  const run = async () => {
    const file = captionFile(project, format);
    try {
      const result = await saveCaptionFile({ ...file, encoding });
      if (result?.path) useEditor.getState().showToast(`Exported ${file.count} captions.`);
    } catch (error) {
      useEditor.getState().showToast(`Couldn't export captions: ${error.message}`);
    }
  };
  return (
    <div className="txt-export">
      <Row label="Format"><Combo value={format} onChange={setFormat} options={EXPORT_FORMATS.map((f) => ({ value: f.id, label: f.label }))} /></Row>
      <Row label="Encoding"><Combo value={encoding} onChange={setEncoding} options={ENCODINGS} /></Row>
      <button type="button" className="txt-btn primary" disabled={!count} onClick={run}>Export captions</button>
    </div>
  );
}
