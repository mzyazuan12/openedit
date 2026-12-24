import { useEffect, useRef, useState } from "react";
import { useEditor } from "./store.js";
import { bridge } from "./bridge.js";
import { Icon } from "./components/Icon.jsx";
import { Logo } from "./Home.jsx";
import { MaterialPanel } from "./panels/MaterialPanel.jsx";
import { PlayerPane } from "./panels/PlayerPane.jsx";
import { Inspector } from "./panels/Inspector.jsx";
import { Timeline } from "./panels/Timeline.jsx";
import { ExportDialog } from "./panels/ExportDialog.jsx";
import { CropDialog, CoverDialog } from "./panels/CropDialog.jsx";
import { ShortcutsDialog } from "./panels/ShortcutsDialog.jsx";
import { hub } from "./hub.js";
import { findSegment, US, frameDuration, projectDuration } from "../engine/project.js";
import * as ops from "../engine/ops.js";

let clipboard = null;

export function Editor() {
  const project = useEditor((s) => s.project);
  const exportOpen = useEditor((s) => s.exportOpen);
  const dialogs = useEditor((s) => s.dialogs);
  const [sizes, setSizes] = useState({ left: 33.5, right: 31, upper: 52 });
  useEffect(() => {
    const onLayout = (e) => setSizes(e.detail);
    window.addEventListener("openedit:layout", onLayout);
    return () => window.removeEventListener("openedit:layout", onLayout);
  }, []);
  const rootRef = useRef(null);

  useEffect(() => {
    const offs = [
      bridge.on?.("menu:import", () => useEditor.getState().importMedia()),
      bridge.on?.("menu:export", () => useEditor.getState().set({ exportOpen: true })),
      bridge.on?.("menu:undo", () => useEditor.getState().undo()),
      bridge.on?.("menu:redo", () => useEditor.getState().redo()),
    ];
    const onKey = (event) => handleKey(event);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      offs.forEach((off) => typeof off === "function" && off());
      useEditor.getState().saveNow();
    };
  }, []);

  const drag = (which) => (event) => {
    event.preventDefault();
    const rect = rootRef.current.getBoundingClientRect();
    const move = (e) => {
      setSizes((s) => {
        if (which === "left") return { ...s, left: clamp(((e.clientX - rect.left) / rect.width) * 100, 22, 50) };
        if (which === "right") return { ...s, right: clamp(((rect.right - e.clientX) / rect.width) * 100, 18, 40) };
        return { ...s, upper: clamp(((e.clientY - rect.top) / rect.height) * 100, 30, 75) };
      });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <>
      <TopBar />
      <div className="editor" ref={rootRef} style={{ "--upper": `${sizes.upper}%` }}>
        <div className="upper" style={{ "--left": `${sizes.left}%`, "--right": `${sizes.right}%` }}>
          <MaterialPanel />
          <div className="splitter" onPointerDown={drag("left")} />
          <PlayerPane />
          <div className="splitter" onPointerDown={drag("right")} />
          <Inspector />
        </div>
        <div className="splitter h" onPointerDown={drag("upper")} />
        <Timeline />
      </div>
      {exportOpen && <ExportDialog project={project} />}
      {dialogs.crop && <CropDialog segmentId={dialogs.crop} />}
      {dialogs.cover && <CoverDialog />}
      {dialogs.shortcuts && <ShortcutsDialog />}
    </>
  );
}

function TopBar() {
  const project = useEditor((s) => s.project);
  const saving = useEditor((s) => s.saving);
  const closeProject = useEditor((s) => s.closeProject);
  const [name, setName] = useState(project.name);
  useEffect(() => setName(project.name), [project.id, project.name]);
  const commitName = () => {
    const s = useEditor.getState();
    if (name.trim() && name !== project.name) s.commit({ ...s.project, name: name.trim() }, { label: "Rename" });
  };
  const [savedAt, setSavedAt] = useState(null);
  useEffect(() => {
    if (!saving) setSavedAt(new Date());
  }, [saving, project]);
  return (
    <div className="topbar">
      <button className="tbtn" onClick={closeProject} title="Home"><Icon name="home" size={14} /></button>
      <span className="autosave">{saving ? "Saving…" : savedAt ? `Auto saved: ${savedAt.toLocaleTimeString([], { hour12: false })}` : ""}</span>
      <div className="title">
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      </div>
      <span className="spacer" />
      <LayoutMenu />
      <button className="tbtn" title="Keyboard shortcuts" onClick={() => useEditor.getState().set({ dialogs: { shortcuts: true } })}><Icon name="keyboard" size={15} /></button>
      <button className="export" onClick={() => useEditor.getState().set({ exportOpen: true })}><Icon name="export" size={13} /> Export</button>
    </div>
  );
}

// Layout presets: Default, Media, Attributes, Vertical.
const LAYOUTS = {
  default: { label: "Default", sizes: { left: 33.5, right: 31, upper: 52 } },
  media: { label: "Media", sizes: { left: 45, right: 24, upper: 58 } },
  attributes: { label: "Attributes", sizes: { left: 26, right: 40, upper: 58 } },
  vertical: { label: "Vertical", sizes: { left: 30, right: 30, upper: 66 } },
};

function LayoutMenu() {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ position: "relative" }}>
      <button className="tbtn" title="Layout" onClick={() => setOpen(!open)}><Icon name="layout" size={15} /><Icon name="chevronDown" size={10} /></button>
      {open && (
        <div className="menu-pop" style={{ right: 0, top: 26 }} onMouseLeave={() => setOpen(false)}>
          {Object.entries(LAYOUTS).map(([id, l]) => (
            <button key={id} onClick={() => { window.dispatchEvent(new CustomEvent("openedit:layout", { detail: l.sizes })); setOpen(false); }}>{l.label}</button>
          ))}
        </div>
      )}
    </span>
  );
}

function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}

function isTyping(event) {
  const el = event.target;
  return el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}

// Editor shortcuts: the same default keymap as the reference editor.
function handleKey(event) {
  if (isTyping(event)) return;
  const s = useEditor.getState();
  const meta = event.metaKey || event.ctrlKey;
  const alt = event.altKey;
  const shift = event.shiftKey;
  const key = event.key.toLowerCase();
  const code = event.code;
  const frame = frameDuration(s.project);
  const player = hub.player;
  const go = (fn) => {
    event.preventDefault();
    fn();
  };
  const cuts = () => [...new Set(s.project.tracks.flatMap((t) => t.segments.flatMap((g) => [g.start, g.start + g.duration])))].sort((a, b) => a - b);
  if (key === " ") return go(() => player?.toggle());
  if (meta && key === "z" && !shift) return go(() => s.undo());
  if ((meta && key === "z" && shift) || (meta && key === "y")) return go(() => s.redo());
  if (meta && shift && key === "k") return go(() => s.commit(ops.splitAt(s.project, s.time), { label: "Split all" }));
  if (meta && (key === "k" || key === "b")) return go(() => s.split());
  if (shift && key === "backspace") return go(() => s.set({ mainMagnet: !s.mainMagnet }));
  if (key === "delete" || key === "backspace") return go(() => s.deleteSelection());
  if (!meta && key === "q") return go(() => s.trimToPlayhead("left"));
  if (!meta && key === "w") return go(() => s.trimToPlayhead("right"));
  if (!meta && key === "v") return go(() => s.set({ tool: "select" }));
  if (!meta && key === "c") return go(() => s.set({ tool: "split" }));
  if (meta && key === "a") return go(() => s.select(s.project.tracks.flatMap((t) => t.segments.map((g) => g.id))));
  if (!meta && key === "a") return go(() => {
    // Select everything right of the playhead (Shift: left of it).
    const ids = s.project.tracks.flatMap((t) => t.segments.filter((g) => (shift ? g.start < s.time : g.start + g.duration > s.time)).map((g) => g.id));
    s.select(ids);
  });
  if (meta && alt && code === "KeyC") return go(() => copyAttributes());
  if (meta && alt && code === "KeyV") return go(() => pasteAttributes());
  if (meta && key === "c") return go(() => {
    clipboard = s.selection.map((id) => findSegment(s.project, id)).filter(Boolean).map((f) => ({ trackKind: f.track.kind, main: f.track.main, segment: structuredClone(f.segment) }));
  });
  if (meta && key === "x") return go(() => {
    clipboard = s.selection.map((id) => findSegment(s.project, id)).filter(Boolean).map((f) => ({ trackKind: f.track.kind, main: f.track.main, segment: structuredClone(f.segment) }));
    s.deleteSelection();
  });
  if (meta && key === "v") return go(() => paste());
  if (meta && key === "d") return go(() => {
    let project = s.project;
    const ids = [];
    for (const id of s.selection) {
      const r = ops.duplicateSegment(project, id);
      project = r.project;
      if (r.segmentId) ids.push(r.segmentId);
    }
    s.commit(project, { label: "Duplicate", select: ids });
  });
  if (!meta && !alt && (key === "=" || key === "+")) return go(() => s.setZoom(s.zoom * 1.25));
  if (!meta && !alt && key === "-") return go(() => s.setZoom(s.zoom / 1.25));
  if (meta && (key === "=" || key === "+")) return go(() => s.setZoom(s.zoom * 1.25));
  if (meta && key === "-") return go(() => s.setZoom(s.zoom / 1.25));
  if (shift && !alt && key === "z") return go(() => hub.fitTimeline?.());
  if (key === "arrowleft") return go(() => player?.seek(s.time - (shift ? US : frame)));
  if (key === "arrowright") return go(() => player?.seek(s.time + (shift ? US : frame)));
  if (key === "arrowup") return go(() => player?.seek(cuts().filter((t) => t < s.time - 1).pop() ?? 0));
  if (key === "arrowdown") return go(() => player?.seek(cuts().find((t) => t > s.time + 1) ?? projectDuration(s.project)));
  if (key === "home") return go(() => player?.seek(0));
  if (key === "end") return go(() => player?.seek(projectDuration(s.project)));
  if (!meta && shift && key === "m") return go(() => {
    const next = s.project.markers.find((m) => m.time > s.time + 1);
    if (next) player?.seek(next.time);
  });
  if (!meta && alt && code === "KeyM") return go(() => s.commit(ops.addMarker(s.project, s.time, "", ["#4dd2ff", "#7ed321", "#ff4d4d", "#bd10e0"][s.project.markers.length % 4]), { label: "Marker" }));
  if (!meta && key === "m") return go(() => s.commit(ops.addMarker(s.project, s.time), { label: "Marker" }));
  if (!meta && key === "s") return go(() => s.set({ snapping: !s.snapping }));
  if (meta && key === "l") return go(() => s.set({ linkage: !s.linkage }));
  if (shift && key === "p") return go(() => s.set({ previewAxis: !s.previewAxis }));
  if (!meta && key === "i") return go(() => s.set({ range: { ...(s.range || {}), start: s.time } }));
  if (!meta && key === "o") return go(() => s.set({ range: { ...(s.range || {}), end: s.time } }));
  if (alt && code === "KeyX") return go(() => s.set({ range: null }));
  if (!meta && key === "k") return go(() => player?.pause());
  if (!meta && key === "l") return go(() => player?.play());
  if (!meta && key === "j") return go(() => { player?.pause(); player?.seek(s.time - US); });
  if (shift && key === "e") return go(() => {
    for (const id of s.selection) {
      const f = findSegment(s.project, id);
      if (f?.segment.opacity != null) s.update(id, { opacity: f.segment.opacity > 0 ? 0 : 1 });
    }
  });
  if (meta && key === "m") return go(() => s.set({ exportOpen: true }));
  if (meta && key === "e") return go(() => s.set({ exportOpen: true }));
  if (meta && key === "i") return go(() => s.importMedia());
  if (meta && key === "n") return go(() => s.newProject());
  if (meta && key === "s") return go(() => s.saveNow());
  if (meta && key === "r") return go(() => s.set({ inspectorTab: "speed" }));
  if (meta && key === ".") return go(() => s.updateSelected({ volume: Math.min(4, (findSegment(s.project, s.selection[0])?.segment.volume ?? 1) * 1.122) }, "vol"));
  if (meta && key === ",") return go(() => s.updateSelected({ volume: Math.max(0, (findSegment(s.project, s.selection[0])?.segment.volume ?? 1) / 1.122) }, "vol"));
  if (key === "`") return go(() => document.querySelector(".player")?.requestFullscreen?.());
  if (key === "escape") return go(() => s.select([]));
}

let attributeClipboard = null;
const ATTRIBUTE_KEYS = ["transform", "opacity", "blend", "adjust", "filter", "effects", "mask", "chroma", "animations", "speed", "volume", "fadeIn", "fadeOut", "voiceEffect", "background"];

function copyAttributes() {
  const s = useEditor.getState();
  const f = s.selection[0] && findSegment(s.project, s.selection[0]);
  if (!f) return;
  attributeClipboard = Object.fromEntries(ATTRIBUTE_KEYS.filter((k) => k in f.segment).map((k) => [k, structuredClone(f.segment[k])]));
  s.showToast("Attributes copied");
}

function pasteAttributes() {
  const s = useEditor.getState();
  if (!attributeClipboard) return;
  let project = s.project;
  for (const id of s.selection) {
    const f = findSegment(project, id);
    if (!f) continue;
    const patch = Object.fromEntries(Object.entries(attributeClipboard).filter(([k]) => k in f.segment));
    if ("speed" in patch) {
      project = ops.setSpeed(project, id, patch.speed);
      delete patch.speed;
    }
    project = ops.updateSegment(project, id, patch);
  }
  s.commit(project, { label: "Paste attributes" });
}

function paste() {
  const s = useEditor.getState();
  if (!clipboard?.length) return;
  let project = s.project;
  const ids = [];
  const base = Math.min(...clipboard.map((c) => c.segment.start));
  for (const item of clipboard) {
    const at = s.time + (item.segment.start - base);
    const { id, start, materialId, ...rest } = item.segment;
    const r = ops.addClip(project, materialId, { at: item.main ? s.time : at, duration: rest.duration, overlay: !item.main && item.trackKind === "video", fields: rest });
    project = r.project;
    ids.push(r.segmentId);
  }
  s.commit(project, { label: "Paste", select: ids });
}
