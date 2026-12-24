// Several clips selected: the controls they all share.

import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import { writeSegment } from "../color/model.js";
import { Group, Slider } from "../color/ui.jsx";
import { TransformGroup, editMany } from "./TransformGroup.jsx";

const VISUAL = new Set(["video", "image", "text", "sticker", "compound"]);
const SOUND = new Set(["video", "audio", "compound"]);

export function MultiSelection() {
  const project = useEditor((s) => s.project);
  const ids = useEditor((s) => s.selection);
  const items = ids
    .map((id) => findSegment(project, id))
    .filter(Boolean)
    .map(({ segment, track }) => ({ segment, kind: project.materials[segment.materialId]?.kind || track.kind }));
  const all = (kinds) => items.length > 0 && items.every((item) => kinds.has(item.kind));
  const first = items[0]?.segment;
  const set = (path, value) => editMany(ids, (now, local) => writeSegment(now, { [path]: value }, local), { mergeKey: path });
  const visual = all(VISUAL);
  const sound = all(SOUND);
  if (!visual && !sound) {
    return <div className="pane inspector"><div className="itabs"><span className="itab title">Details</span></div><Notice title="Multiple clips selected" text="Couldn't make adjustment under current status" /></div>;
  }
  const volume = first.volume ?? 1;
  return (
    <div className="pane inspector">
      <div className="itabs"><span className="itab on">{visual ? "Basic" : "Audio"}</span></div>
      <div className="ibody">
        {visual && <TransformGroup key={ids.join()} segment={first} ids={ids} />}
        {visual && <Group title="Blend"><Slider label="Opacity" def={100} value={Math.round((first.opacity ?? 1) * 100)} onChange={(v) => set("opacity", v / 100)} /></Group>}
        {sound && <Group title="Basic"><Slider label="Volume (dB)" min={-60} max={20} step={0.1} value={volume > 0.001 ? 20 * Math.log10(volume) : -60} onChange={(db) => set("volume", db <= -60 ? 0 : 10 ** (db / 20))} /></Group>}
      </div>
    </div>
  );
}

export function Notice({ title, text, children }) {
  return (
    <div className="ins-notice">
      <svg width="140" height="81" viewBox="0 0 140 81" fill="none" stroke="#636363" strokeWidth="1.5">
        <rect x="14" y="14" width="66" height="22" rx="4" /><rect x="38" y="42" width="88" height="22" rx="4" fill="#303030" stroke="var(--accent)" /><path d="M58 6v69" stroke="#949494" />
      </svg>
      <strong>{title}</strong>
      <span>{text}</span>
      {children}
    </div>
  );
}
