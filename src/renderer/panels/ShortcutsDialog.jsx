import { useEditor } from "../store.js";
import { Icon } from "../components/Icon.jsx";

const GROUPS = [
  ["Playback", [["Play / pause", "Space"], ["Previous / next frame", "← / →"], ["Back / forward 1 s", "⇧← / ⇧→"], ["Previous / next cut", "↑ / ↓"], ["Start / end", "Home / End"], ["Shuttle", "J / K / L"], ["Full screen", "`"]]],
  ["Editing", [["Split", "⌘K"], ["Split all tracks", "⇧⌘K"], ["Delete left / right of playhead", "Q / W"], ["Delete", "⌫"], ["Select / split tool", "V / C"], ["Select right / left of playhead", "A / ⇧A"], ["Select all", "⌘A"], ["Copy / cut / paste", "⌘C / ⌘X / ⌘V"], ["Duplicate", "⌘D"], ["Copy / paste attributes", "⌥⌘C / ⌥⌘V"], ["Show / hide clip", "⇧E"], ["Undo / redo", "⌘Z / ⇧⌘Z"]]],
  ["Timeline", [["Add marker", "M"], ["Marker in another colour", "⌥M"], ["Next marker", "⇧M"], ["Range in / out", "I / O"], ["Clear range", "⌥X"], ["Auto snapping", "S"], ["Main track magnet", "⇧⌫"], ["Linkage", "⌘L"], ["Preview axis", "⇧P"], ["Zoom in / out", "+ / -"], ["Fit timeline", "⇧Z"]]],
  ["Project", [["New project", "⌘N"], ["Import media", "⌘I"], ["Export", "⌘M or ⌘E"], ["Save", "⌘S"], ["Speed panel", "⌘R"], ["Volume up / down", "⌘. / ⌘,"]]],
];

export function ShortcutsDialog() {
  const close = () => useEditor.setState({ dialogs: {} });
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">Keyboard shortcuts<button className="iconbtn" onClick={close}><Icon name="close" /></button></div>
        <div className="modal-b" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 28px" }}>
          {GROUPS.map(([title, rows]) => (
            <div key={title} style={{ marginBottom: 16 }}>
              <div className="section-h">{title}</div>
              {rows.map(([label, keys]) => (
                <div key={label} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
                  <span style={{ color: "var(--text-2)" }}>{label}</span><span style={{ fontFamily: "SF Mono, Menlo, monospace" }}>{keys}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
