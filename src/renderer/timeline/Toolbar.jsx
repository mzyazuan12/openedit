// The 32 px timeline toolbar.

import { useRef, useState, useEffect } from "react";
import { useEditor } from "../store.js";
import * as ops from "../../engine/ops.js";
import { LINK_KINDS, DEFAULT_LINKED } from "../../engine/linkage.js";
import * as act from "./actions.js";
import { TIcon } from "./icons.jsx";
import { useTimelineUI } from "./ui.js";
import { BeatsTools } from "../audio/index.js";

export const TOOLS = [
  { id: "select", icon: "select", label: "Select", key: "V" },
  { id: "split", icon: "splitTool", label: "Split", key: "C" },
  { id: "selectRight", icon: "selectRight", label: "Select right", key: "⇧A" },
  { id: "selectLeft", icon: "selectLeft", label: "Select left", key: "A" },
];

const MIN_ZOOM = 2;
const ZOOM_SPAN = 1000; // slider 0..100 maps 2 → 2000 px per second

function Button({ icon, title, on, disabled, onClick, className = "" }) {
  return (
    <button className={`tl-btn ${on ? "on" : ""} ${className}`} title={title} disabled={disabled} onClick={onClick}>
      <TIcon name={icon} size={18} />
    </button>
  );
}

export function Toolbar() {
  const s = useEditor();
  const { project, time, selection, zoom, tool } = s;
  const openMenu = useTimelineUI((u) => u.openMenu);
  const skimMode = useTimelineUI((u) => u.skimMode);

  const items = selection.map((id) => {
    for (const track of project.tracks) {
      const segment = track.segments.find((g) => g.id === id);
      if (segment) return { track, segment, material: project.materials[segment.materialId] };
    }
    return null;
  }).filter(Boolean);
  const under = (i) => time >= i.segment.start && time < i.segment.start + i.segment.duration;
  const anyUnder = project.tracks.some((t) => !t.locked && t.segments.some((g) => under({ segment: g })));
  const videoUnder = project.tracks.some((t) => !t.locked && t.kind === "video" && t.segments.some((g) => under({ segment: g }) && project.materials[g.materialId]?.kind === "video" && !g.freeze && (selection.includes(g.id) || (t.main && !items.some(under)))));
  const videoSelected = items.some((i) => i.material?.kind === "video" || i.material?.kind === "compound");
  const visual = items.some((i) => i.segment.transform && i.track.kind !== "audio");
  const croppable = items.length === 1 && Boolean(items[0].segment.crop) && items[0].material?.kind !== "compound";
  const soundAction = items.some((i) => i.track.kind === "video" && i.material?.kind === "video") ? act.videoAudioAction() : null;

  const toolItem = TOOLS.find((t) => t.id === tool) || TOOLS[0];
  const pickTool = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    openMenu(box.left, box.bottom + 4, TOOLS.map((t) => ({ label: t.label, shortcut: t.key, checked: t.id === toolItem.id, onClick: () => useEditor.setState({ tool: t.id }) })));
  };
  const linkageMenu = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const build = () => {
      const current = useEditor.getState().project.linkKinds || DEFAULT_LINKED;
      return [
        { label: "Linkage settings", disabled: true },
        ...LINK_KINDS.map(([id, label]) => ({
          label, keepOpen: true, checked: current.includes(id),
          onClick: () => {
            const state = useEditor.getState();
            const next = current.includes(id) ? current.filter((k) => k !== id) : [...current, id];
            state.commit({ ...state.project, linkKinds: next }, { label: "Linkage settings" });
            openMenu(box.left, box.bottom + 4, build());
          },
        })),
      ];
    };
    openMenu(box.left, box.bottom + 4, build());
  };
  const axisMenu = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    openMenu(box.left, box.bottom + 4, [["both", "Picture and sound"], ["sound", "Sound only"]].map(([id, label]) => ({
      label, checked: skimMode === id,
      onClick: () => {
        useTimelineUI.setState({ skimMode: id });
        useEditor.setState({ previewAxis: true });
      },
    })));
  };

  // The middle strip scrolls when it does not fit.
  const strip = useRef(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const el = strip.current;
    const check = () => setOverflow(el.scrollWidth > el.clientWidth + 1);
    const observer = new ResizeObserver(check);
    observer.observe(el);
    check();
    return () => observer.disconnect();
  }, [soundAction?.label]);

  const inside = ops.compoundPath(project);
  const magnet = ops.magnetOn(project);
  const slider = Math.round((Math.log(zoom / MIN_ZOOM) / Math.log(ZOOM_SPAN)) * 1000) / 10;

  return (
    <div className="tl-toolbar">
      <div className="tl-tools">
        <button className="tl-toolcombo" title={`${toolItem.label} (${toolItem.key})`} onClick={pickTool}>
          <TIcon name={toolItem.icon} size={18} />
          <span className="tl-caret"><TIcon name="caret" size={14} /></span>
        </button>
        <span className="tl-sep" />
      </div>
      <div className="tl-strip" ref={strip}>
        <Button icon="undo" title="Undo (⌘Z)" disabled={!s.canUndo} onClick={s.undo} />
        <Button icon="redo" title="Redo (⇧⌘Z)" disabled={!s.canRedo} onClick={s.redo} />
        <span className="tl-sep" />
        <Button icon="split" title="Split (⌘B)" disabled={!anyUnder} onClick={act.split} />
        <Button icon="deleteLeft" title="Delete left (Q)" disabled={!anyUnder} onClick={() => act.deleteSide("left")} />
        <Button icon="deleteRight" title="Delete right (W)" disabled={!anyUnder} onClick={() => act.deleteSide("right")} />
        <Button icon="trash" title="Delete (⌫)" disabled={!selection.length} onClick={act.deleteSelection} />
        <span className="tl-sep" />
        <Button icon="freeze" title="Freeze" disabled={!videoUnder} onClick={act.freeze} />
        <Button icon="reverse" title="Reverse" disabled={!videoSelected} onClick={act.reverse} />
        <Button icon="mirror" title="Mirror" disabled={!visual} onClick={act.mirror} />
        <Button icon="rotate" title="Rotate" disabled={!visual} onClick={act.rotate} />
        <Button icon="crop" title="Crop" disabled={!croppable} onClick={act.crop} />
        {soundAction && <Button icon="detach" title={`${soundAction.label} (⇧⌘L)`} onClick={soundAction.run} />}
        {items.length === 1 && items[0].track.kind === "audio" && <><span className="tl-sep" /><BeatsTools segment={items[0].segment} /></>}
      </div>
      {overflow && (
        <button className="tl-more" title="More" onClick={() => {
          const el = strip.current;
          el.scrollLeft = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 ? 0 : el.scrollLeft + el.clientWidth;
        }}><TIcon name="chevronRight" size={16} /></button>
      )}
      <div className="tl-name">
        {inside.length > 0 && <button className="tl-btn tl-back" title="Back" onClick={act.closeCompound}><TIcon name="back" size={14} /></button>}
        <span>{inside.length ? inside[inside.length - 1] : "Timeline 01"}</span>
      </div>
      <div className="tl-right">
        <Button icon="mic" title="Record voiceover" on={s.recorder} onClick={() => useEditor.setState({ recorder: !s.recorder })} />
        <span className="tl-sep" />
        <Button icon="magnet" title="Main track magnet (⇧⌫)" on={magnet} onClick={act.toggleMagnet} />
        <Button icon="snap" title="Auto snapping (S)" on={s.snapping} onClick={() => useEditor.setState({ snapping: !s.snapping })} />
        <span className="tl-split-btn">
          <Button icon="linkage" title="Linkage (⌘L)" on={s.linkage} onClick={() => useEditor.setState({ linkage: !s.linkage })} />
          <button className="tl-caretbtn" title="Linkage settings" onClick={linkageMenu}><TIcon name="caret" size={12} /></button>
        </span>
        <span className="tl-split-btn">
          <Button icon="axis" title="Preview axis (⇧P)" on={s.previewAxis} onClick={() => useEditor.setState({ previewAxis: !s.previewAxis })} />
          <button className="tl-caretbtn" title="Preview axis options" onClick={axisMenu}><TIcon name="caret" size={12} /></button>
        </span>
        <span className="tl-sep" />
        <Button icon="fit" title="Zoom to fit (⇧Z)" onClick={act.zoomFit} />
        <Button icon="zoomOut" title="Zoom out (-)" onClick={() => s.setZoom(zoom / 1.3)} />
        <input className="tl-zoom" type="range" min="0" max="100" step="0.1" value={slider} style={{ "--fill": `${slider}%` }}
          onChange={(e) => s.setZoom(MIN_ZOOM * ZOOM_SPAN ** (e.target.value / 100))} />
        <Button icon="zoomIn" title="Zoom in (+)" onClick={() => s.setZoom(zoom * 1.3)} />
      </div>
    </div>
  );
}
