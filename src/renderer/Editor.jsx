import { useEffect, useRef, useState } from "react";
import { useEditor } from "./store.js";
import { bridge } from "./bridge.js";
import { Icon } from "./components/Icon.jsx";
import { MaterialPanel } from "./panels/MaterialPanel.jsx";
import { PlayerPane } from "./panels/PlayerPane.jsx";
import { Inspector } from "./panels/Inspector.jsx";
import { Timeline } from "./panels/Timeline.jsx";
import { ExportDialog } from "./panels/ExportDialog.jsx";
import { CropDialog, CoverDialog } from "./panels/CropDialog.jsx";
import { ShortcutsDialog } from "./panels/ShortcutsDialog.jsx";
import { SettingsDialog } from "./settings/SettingsDialog.jsx";
import { getSettings } from "./settings/settingsStore.js";
import { translateKey } from "./settings/keymap.js";
import { AudioMeter, VoiceoverRecorder } from "./audio/index.js";
import { PlayerOverlays, useOverlayActive } from "./color/index.js";
import { findSegment } from "../engine/project.js";
import * as timeline from "./timeline/actions.js";
import { seek, shuttle, togglePlay } from "./timeline/transport.js";
import { useTimelineUI } from "./timeline/ui.js";

// Where the four panels sit. Areas: m media, p player, d details, t timeline;
// "." cells are the 8 px gaps that hold the splitters.
export const LAYOUTS = {
  default: { label: "Default", about: "Balanced panel layout.", areas: ["m . p . d", "t t t t t"], sizes: { first: 30, last: 28, upper: 58 } },
  media: { label: "Media", about: "Expands the media panel.", areas: ["m . p . d", "m . t t t"], sizes: { first: 33, last: 30, upper: 60 } },
  attributes: { label: "Attributes", about: "Expands the attribute panel.", areas: ["m . p . d", "t t t . d"], sizes: { first: 31, last: 33, upper: 60 } },
  vertical: { label: "Vertical", about: "Ideal for vertical videos on social media.", areas: ["m . d . p", "t t t . p"], sizes: { first: 34, last: 33, upper: 60 } },
};
const LAYOUT_KEY = "openedit.layout";
const MIN = { first: 340, middle: 364, last: 370, upper: 240, timeline: 200, gap: 8 };

function savedLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "null");
    if (LAYOUTS[saved?.id]) return { id: saved.id, sizes: { ...LAYOUTS[saved.id].sizes, ...saved.sizes } };
  } catch {
    // A damaged entry only means the default layout is used.
  }
  return { id: "default", sizes: LAYOUTS.default.sizes };
}

export function Editor() {
  const project = useEditor((s) => s.project);
  const exportOpen = useEditor((s) => s.exportOpen);
  const dialogs = useEditor((s) => s.dialogs);
  const recorder = useEditor((s) => s.recorder);
  const [layout, setLayout] = useState(savedLayout);
  const rootRef = useRef(null);
  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // The layout is simply not remembered.
    }
  }, [layout]);
  const chooseLayout = (id) => setLayout({ id, sizes: LAYOUTS[id].sizes });

  useEffect(() => {
    const store = () => useEditor.getState();
    const offs = [
      bridge.on?.("menu:import", () => store().importMedia()),
      bridge.on?.("menu:export", () => store().set({ exportOpen: true })),
      bridge.on?.("menu:undo", () => store().undo()),
      bridge.on?.("menu:redo", () => store().redo()),
      bridge.on?.("menu:save", () => store().saveNow()),
      bridge.on?.("menu:new-project", () => store().newProject()),
      bridge.on?.("menu:settings", () => store().set({ dialogs: { settings: true } })),
      bridge.on?.("menu:shortcuts", () => store().set({ dialogs: { shortcuts: true } })),
      bridge.on?.("menu:home", () => store().closeProject()),
      ...Object.keys(LAYOUTS).map((id) => bridge.on?.(`menu:layout-${id}`, () => chooseLayout(id))),
    ];
    const onKey = (event) => {
      if (isTyping(event)) return;
      const translated = translateKey(event, getSettings().keymap);
      if (translated) handleKey(translated);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      offs.forEach((off) => typeof off === "function" && off());
      store().saveNow();
    };
  }, []);

  const drag = (which) => (event) => {
    event.preventDefault();
    const rect = rootRef.current.getBoundingClientRect();
    const width = rect.width - 2 * MIN.gap;
    const height = rect.height - MIN.gap;
    // Taking the pointer keeps the drag going over the player and timeline.
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const move = (e) => setLayout((now) => {
      const { first, last, upper } = now.sizes;
      const lastPx = Math.max(MIN.last, (last / 100) * width);
      const firstPx = Math.max(MIN.first, (first / 100) * width);
      if (which === "first") return withSize(now, { first: (clamp(e.clientX - rect.left, MIN.first, width - lastPx - MIN.middle) / width) * 100 });
      if (which === "last") return withSize(now, { last: (clamp(rect.right - e.clientX, MIN.last, width - firstPx - MIN.middle) / width) * 100 });
      return withSize(now, { upper: (clamp(e.clientY - rect.top, MIN.upper, height - MIN.timeline) / height) * 100 || upper });
    });
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const { areas } = LAYOUTS[layout.id];
  const { first, last, upper } = layout.sizes;
  // A panel that runs the full height also fills the gap row on its side.
  const full = { media: "m", attributes: "d", vertical: "p" }[layout.id];
  const gapRow = [full === "m" ? "m" : ".", ".", ".", ".", full && full !== "m" ? full : "."].join(" ");
  const grid = {
    gridTemplateAreas: `"${areas[0]}" "${gapRow}" "${areas[1]}"`,
    gridTemplateColumns: `minmax(${MIN.first}px, ${first}fr) 8px minmax(${MIN.middle}px, ${100 - first - last}fr) 8px minmax(${MIN.last}px, ${last}fr)`,
    gridTemplateRows: `minmax(${MIN.upper}px, ${upper}fr) 8px minmax(${MIN.timeline}px, ${100 - upper}fr)`,
  };
  const place = (area) => ({ gridArea: area });
  const fullLeft = layout.id === "media";
  const fullRight = layout.id === "attributes" || layout.id === "vertical";

  return (
    <>
      <TopBar layout={layout.id} onLayout={chooseLayout} />
      <div className="editor" ref={rootRef} style={grid}>
        <div className="slot" style={place("m")}><MaterialPanel /></div>
        <div className="slot" style={place("p")}><PlayerPane meter={AudioMeter} overlay={PlayerOverlays} useOverlayActive={useOverlayActive} /></div>
        <div className="slot" style={place("d")}><Inspector /></div>
        <div className="slot" style={place("t")}><Timeline /></div>
        <div className="splitter" style={{ gridColumn: 2, gridRow: fullLeft ? "1 / -1" : 1 }} onPointerDown={drag("first")} />
        <div className="splitter" style={{ gridColumn: 4, gridRow: fullRight ? "1 / -1" : 1 }} onPointerDown={drag("last")} />
        <div className="splitter h" style={{ gridRow: 2, gridColumn: fullLeft ? "3 / -1" : fullRight ? "1 / 4" : "1 / -1" }} onPointerDown={drag("upper")} />
      </div>
      {exportOpen && <ExportDialog project={project} />}
      {dialogs.crop && <CropDialog segmentId={dialogs.crop} />}
      {dialogs.cover && <CoverDialog />}
      {dialogs.shortcuts && <ShortcutsDialog />}
      {dialogs.settings && <SettingsDialog tab={typeof dialogs.settings === "string" ? dialogs.settings : undefined} onClose={() => useEditor.setState({ dialogs: {} })} />}
      {recorder && <VoiceoverRecorder onClose={() => useEditor.setState({ recorder: false })} />}
    </>
  );
}

const withSize = (layout, patch) => ({ ...layout, sizes: { ...layout.sizes, ...patch } });

function TopBar({ layout, onLayout }) {
  const project = useEditor((s) => s.project);
  const saving = useEditor((s) => s.saving);
  const closeProject = useEditor((s) => s.closeProject);
  const [name, setName] = useState(project.name);
  useEffect(() => setName(project.name), [project.id, project.name]);
  const commitName = () => {
    const s = useEditor.getState();
    if (name.trim() && name !== project.name) s.commit({ ...s.project, name: name.trim() }, { label: "Rename" });
    else setName(project.name);
  };
  const [savedAt, setSavedAt] = useState(null);
  useEffect(() => {
    if (!saving) setSavedAt(new Date());
  }, [saving]);
  return (
    <div className="topbar">
      <button className="tbtn" onClick={closeProject} title="Back to home page (⌥⌘Q)"><Icon name="home" size={14} /></button>
      <span className="autosave">{savedAt ? `Auto saved: ${savedAt.toLocaleTimeString([], { hour12: false })}` : ""}</span>
      <div className="title" data-value={name}>
        <input value={name} maxLength={50} spellCheck={false} aria-label="Project name" onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      </div>
      <span className="spacer" />
      <LayoutMenu current={layout} onPick={onLayout} />
      <button className="tbtn" title="Shortcuts" onClick={() => useEditor.getState().set({ dialogs: { shortcuts: true } })}><Icon name="keyboard" size={16} /></button>
      <button className="export" onClick={() => useEditor.getState().set({ exportOpen: true })}><Icon name="export" size={14} />Export</button>
    </div>
  );
}

// Boxes of the 48 x 48 layout pictures: media, player, details, timeline.
const PICTURES = {
  default: [[5, 10, 10, 16], [17, 10, 14, 16], [33, 10, 10, 16], [5, 28, 38, 10]],
  media: [[5, 10, 12, 28], [19, 10, 11, 16], [32, 10, 11, 16], [19, 28, 24, 10]],
  attributes: [[5, 10, 11, 16], [18, 10, 11, 16], [31, 10, 12, 28], [5, 28, 24, 10]],
  vertical: [[5, 10, 11, 16], [31, 10, 12, 28], [18, 10, 11, 16], [5, 28, 24, 10]],
};
const LIT = { default: -1, media: 0, attributes: 2, vertical: 1 };

function LayoutMenu({ current, onPick }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => !ref.current?.contains(e.target) && setOpen(false);
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [open]);
  return (
    <span className="layoutmenu" ref={ref}>
      <button className={`tbtn layout ${open ? "on" : ""}`} title="Layout" onClick={() => setOpen(!open)}><Icon name="layout" size={16} />Layout<Icon name="chevronDown" size={12} /></button>
      {open && (
        <div className="layoutpop" role="menu">
          {Object.entries(LAYOUTS).map(([id, l]) => (
            <button key={id} role="menuitemradio" aria-checked={current === id} onClick={() => { onPick(id); setOpen(false); }}>
              <svg width="48" height="48" viewBox="0 0 48 48">{PICTURES[id].map(([x, y, w, h], i) => <rect key={i} x={x} y={y} width={w} height={h} rx="1.5" fill={LIT[id] === i ? "var(--accent)" : "#636363"} />)}</svg>
              <span><b>{l.label}</b><i>{l.about}</i></span>
              {current === id && <Icon name="check" size={16} />}
            </button>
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
  if (!el) return false;
  // Sliders and checkboxes keep focus after a click; only arrows belong to them.
  if (el.tagName === "INPUT" && (el.type === "range" || el.type === "checkbox")) return event.key.startsWith("Arrow");
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

// Editor shortcuts: the same default keymap as the reference editor. Letter
// keys combined with ⌥ are matched by `code`, since ⌥ changes `key` on macOS.
function handleKey(event) {
  if (useTimelineUI.getState().dialog) return;
  const s = useEditor.getState();
  const meta = event.metaKey || event.ctrlKey;
  const alt = event.altKey;
  const shift = event.shiftKey;
  const key = event.key.toLowerCase();
  const code = event.code;
  const plain = !meta && !alt;
  const go = (fn) => {
    event.preventDefault();
    fn();
  };

  // ⌥ combinations
  if (alt) {
    if (meta && code === "KeyC") return go(timeline.copyAttributes);
    if (meta && code === "KeyV") return go(timeline.pasteAttributes);
    if (meta && code === "KeyQ") return go(s.closeProject);
    if (!meta && code === "KeyG") return go(shift ? timeline.breakCompound : timeline.createCompound);
    if (!meta && code === "KeyK") return go(shift ? timeline.addBasicKeyframe : timeline.toggleKeyframePanel);
    if (!meta && code === "KeyM") return go(() => (shift ? timeline.jumpMarker(-1) : timeline.addMarker({ otherColor: true })));
    if (!meta && code === "KeyX") return go(timeline.cancelRange);
  }

  if (key === " ") return go(togglePlay);
  if (meta) {
    if (key === "z") return go(shift ? s.redo : s.undo);
    if (key === "y") return go(s.redo);
    if (key === "k" && shift) return go(timeline.splitAll);
    if (key === "k" || key === "b") return go(timeline.split);
    if (key === "a") return go(timeline.selectAll);
    if (key === "c") return go(timeline.copy);
    if (key === "x") return go(timeline.cut);
    if (key === "v") return go(timeline.paste);
    if (key === "d") return go(timeline.duplicate);
    if (key === "g") return go(shift ? timeline.ungroup : timeline.group);
    if (key === "l" && shift) return go(() => timeline.videoAudioAction()?.run());
    if (key === "l") return go(() => s.set({ linkage: !s.linkage }));
    if (key === "m" || key === "e") return go(() => s.set({ exportOpen: true }));
    if (key === "i") return go(() => s.importMedia());
    if (key === "n") return go(() => s.newProject());
    if (key === "s") return go(() => s.saveNow());
    if (key === "r") return go(() => s.set({ inspectorTab: "speed" }));
    if (key === "." || key === ",") {
      const volume = findSegment(s.project, s.selection[0])?.segment.volume ?? 1;
      const next = key === "." ? Math.min(10, volume * 1.122) : volume / 1.122;
      return go(() => s.updateSelected({ volume: next }, "vol"));
    }
  }

  if (key === "delete" || key === "backspace") return go(shift && key === "backspace" ? timeline.toggleMagnet : timeline.deleteSelection);
  if (key === "=" || key === "+") return go(() => s.setZoom(s.zoom * 1.25));
  if (key === "-") return go(() => s.setZoom(s.zoom / 1.25));
  if (key === "arrowleft") return go(() => timeline.step(shift ? -getSettings().largeStepFrames : -1));
  if (key === "arrowright") return go(() => timeline.step(shift ? getSettings().largeStepFrames : 1));
  if (key === "arrowup") return go(() => timeline.jumpCut(-1));
  if (key === "arrowdown") return go(() => timeline.jumpCut(1));
  if (key === "home") return go(() => seek(0));
  if (key === "end") return go(() => seek(Number.MAX_SAFE_INTEGER));

  if (!plain) return;
  if (key === "q") return go(() => timeline.deleteSide("left"));
  if (key === "w") return go(() => timeline.deleteSide("right"));
  if (key === "v") return go(() => s.set({ tool: "select" }));
  if (key === "c") return go(() => s.set({ tool: "split" }));
  if (key === "a") return go(() => s.set({ tool: shift ? "selectRight" : "selectLeft" }));
  if (key === "b" && shift) return go(timeline.addSpeedPoint);
  if (key === "e" && shift) return go(timeline.toggleDisabled);
  if (key === "z" && shift) return go(timeline.zoomFit);
  if (key === "p" && shift) return go(() => s.set({ previewAxis: !s.previewAxis }));
  if (key === "x" && shift) return go(timeline.rangeFromSelection);
  if (key === "m") return go(() => (shift ? timeline.jumpMarker(1) : timeline.addMarker()));
  if (key === "s") return go(() => s.set({ snapping: !s.snapping }));
  if (key === "i") return go(() => timeline.setRangeEdge("start"));
  if (key === "o") return go(() => timeline.setRangeEdge("end"));
  if (key === "j" || key === "k" || key === "l") return go(() => !event.repeat && shuttle(key === "j" ? -1 : key === "l" ? 1 : 0));
  if (key === "`") return go(() => (document.fullscreenElement ? document.exitFullscreen() : document.querySelector(".player")?.requestFullscreen?.()));
  if (key === "escape") return go(() => (s.tool !== "select" ? s.set({ tool: "select" }) : s.select([])));
}
