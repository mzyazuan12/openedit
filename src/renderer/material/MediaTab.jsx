// Media tab: imported files with search, sorting, filtering and hover scrub.

import { useMemo, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { Icon } from "../components/Icon.jsx";
import { formatTimecode } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { Confirm, NameDialog, PopMenu } from "../home/ui.jsx";
import { dragData } from "./drag.js";

const SORTS = [["addedAt", "Time imported"], ["name", "Name"], ["duration", "Duration"], ["kind", "Type"]];
const FILTERS = [["all", "All"], ["video", "Video"], ["audio", "Audio"], ["image", "Photo"]];
const PREFS = "openedit.media";

function prefs() {
  try {
    return { view: "grid", sort: "addedAt", down: false, filter: "all", ...JSON.parse(localStorage.getItem(PREFS) || "{}") };
  } catch {
    return { view: "grid", sort: "addedAt", down: false, filter: "all" };
  }
}

export function MediaTab({ sub }) {
  const project = useEditor((s) => s.project);
  const importMedia = useEditor((s) => s.importMedia);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState(prefs);
  const [menu, setMenu] = useState(null);     // { x, y, items, width }
  const [dialog, setDialog] = useState(null); // { type, material }
  const [picked, setPicked] = useState([]);
  const option = (patch) => setOptions((o) => {
    const next = { ...o, ...patch };
    localStorage.setItem(PREFS, JSON.stringify(next));
    return next;
  });

  const all = useMemo(() => Object.values(project.materials).filter((m) => m.imported), [project.materials]);
  const used = useMemo(() => new Set(project.tracks.flatMap((t) => t.segments.flatMap((s) => [s.materialId, s.original?.materialId, s.cutout?.materialId]))), [project.tracks]);
  if (!all.length && sub !== "favorites") return <Empty importMedia={importMedia} />;

  const { sort, down, filter, view } = options;
  const shown = all
    .filter((m) => (sub !== "favorites" || m.favorite) && (filter === "all" || m.kind === filter) && (m.name || "").toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => {
      const x = a[sort] ?? 0;
      const y = b[sort] ?? 0;
      return (typeof x === "string" ? x.localeCompare(String(y)) : x - y) * (down ? -1 : 1);
    });
  const under = (e, items, width = 137) => {
    const box = e.currentTarget.getBoundingClientRect();
    setMenu({ x: box.left, y: box.bottom + 4, items, width });
  };
  const pick = (e, id) => setPicked((now) => (e.metaKey || e.shiftKey ? (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]) : [id]));

  const context = (e, material) => {
    e.preventDefault();
    const ids = picked.includes(material.id) ? picked : [material.id];
    setPicked(ids);
    const s = useEditor.getState();
    setMenu({
      x: e.clientX, y: e.clientY, width: 180,
      items: [
        { label: "Add to track", onClick: () => ids.forEach((id) => useEditor.getState().addToTimeline(id)) },
        "-",
        { label: "Delete", onClick: () => (ids.some((id) => inUse(s.project, id)) ? setDialog({ type: "delete", ids }) : removeMaterials(ids)) },
        { label: "Rename", disabled: ids.length > 1, onClick: () => setDialog({ type: "rename", material }) },
        { label: "Open file location", disabled: !material.path || Boolean(material.url), onClick: () => bridge.app?.reveal(material.path) },
        { label: material.favorite ? "Remove from favorites" : "Add to favorites", onClick: () => ids.forEach((id) => useEditor.getState().updateMaterial(id, { favorite: !material.favorite })) },
        "-",
        { label: "Link to media", disabled: ids.length > 1 || !material.path, onClick: () => relink(material) },
      ],
    });
  };

  return (
    <>
      <div className="mtoolbar">
        <button type="button" className="pill" onClick={() => importMedia()}><span className="plus"><Icon name="plus" size={9} stroke={3} /></span>Import</button>
        <label className="msearch"><Icon name="search" size={14} /><input placeholder="Search media" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <span className="mgrow" />
        <button type="button" className="mtool" title={view === "grid" ? "Grid" : "List"} onClick={(e) => under(e, [["grid", "Grid"], ["list", "List"]].map(([id, label]) => ({ label, checked: view === id, onClick: () => option({ view: id }) })), 90)}><Icon name={view === "grid" ? "grid" : "list"} size={16} /></button>
        <i className="msep" />
        <button type="button" className="mtool" title="Sort" onClick={(e) => under(e, [
          ...SORTS.map(([id, label]) => ({ label, checked: sort === id, onClick: () => option({ sort: id }) })),
          "-",
          { label: "Ascending", checked: !down, onClick: () => option({ down: false }) },
          { label: "Descending", checked: down, onClick: () => option({ down: true }) },
        ])}><Icon name="sort" size={16} /></button>
        <i className="msep" />
        <button type="button" className={`mtool ${filter !== "all" ? "on" : ""}`} title="Filter" onClick={(e) => under(e, FILTERS.map(([id, label]) => ({ label, checked: filter === id, onClick: () => option({ filter: id }) })), 90)}><Icon name="funnel" size={16} /></button>
      </div>
      <div className={view === "grid" ? "mfiles" : "mfiles list"} onClick={(e) => e.target === e.currentTarget && setPicked([])}>
        {shown.map((m) => <File key={m.id} material={m} used={used.has(m.id)} on={picked.includes(m.id)} onPick={pick} onMenu={context} />)}
      </div>
      {!shown.length && <div className="empty">{sub === "favorites" ? "Your favorite items will appear here." : "No content"}</div>}
      {menu && <PopMenu {...menu} onClose={() => setMenu(null)} />}
      {dialog?.type === "rename" && <NameDialog title="Rename" initial={dialog.material.name} onSubmit={(name) => useEditor.getState().updateMaterial(dialog.material.id, { name })} onClose={() => setDialog(null)} />}
      {dialog?.type === "delete" && <Confirm title="Delete this media?" message="It is used on the timeline. Those clips will be deleted too." ok="Delete" onOk={() => removeMaterials(dialog.ids)} onClose={() => setDialog(null)} />}
    </>
  );
}

function File({ material: m, used, on, onPick, onMenu }) {
  const info = useEditor((s) => s.mediaInfo[m.id]);
  const [at, setAt] = useState(null); // hover position, 0..1
  const pictures = info?.thumbnails || [];
  const picture = pictures.length ? pictures[Math.min(pictures.length - 1, Math.floor((at ?? 0.34) * pictures.length))] : m.kind === "image" ? m.url : null;
  const add = (e) => {
    e.stopPropagation();
    useEditor.getState().addToTimeline(m.id);
  };
  return (
    <div className={`mfile ${on ? "on" : ""}`} title={m.name} draggable onDragStart={(e) => dragData(e, { materialId: m.id })} onClick={(e) => onPick(e, m.id)} onDoubleClick={add} onContextMenu={(e) => onMenu(e, m)}>
      <div className={`mthumb ${m.kind}`} onPointerMove={(e) => { const box = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(0.999, (e.clientX - box.left) / box.width))); }} onPointerLeave={() => setAt(null)}>
        {m.kind === "audio" ? <Wave data={info?.waveform} /> : picture ? <img src={picture} alt="" draggable={false} /> : <Icon name="media" size={22} />}
        {at !== null && m.kind === "video" && pictures.length > 1 && <i className="mscrub" style={{ left: `${at * 100}%` }} />}
        {used && <span className="madded">Added</span>}
        {m.duration ? <span className="mtime">{formatTimecode(m.duration, 30).slice(3, 8)}</span> : null}
        <button type="button" className="madd" title="Add to track" onClick={add}><Icon name="plus" size={11} stroke={2.6} /></button>
      </div>
      <span className="mname">{m.name}</span>
    </div>
  );
}

function Wave({ data }) {
  const peaks = data?.peaks || data || [];
  if (!peaks.length) return <Icon name="audio" size={22} />;
  const bars = Array.from({ length: 56 }, (_, i) => Math.min(1, Math.abs(peaks[Math.floor((i / 56) * peaks.length)] || 0)));
  return <svg viewBox="0 0 112 60" preserveAspectRatio="none">{bars.map((v, i) => <rect key={i} x={i * 2} y={30 - v * 26} width="1.2" height={Math.max(1, v * 52)} fill="#5aa2e8" />)}</svg>;
}

function Empty({ importMedia }) {
  return (
    <div className="mempty">
      <button type="button" className="import-big" onClick={() => importMedia()}>
        <span className="row1"><span className="plus"><Icon name="plus" size={12} stroke={2.6} /></span>Import</span>
        <span className="hint">Drag and drop videos, photos, and audio files here</span>
      </button>
      <div className="create-row">
        <button type="button" onClick={() => useEditor.setState({ leftTab: "text", leftSub: "tts" })}><Icon name="text" size={16} />Text to speech</button>
        <button type="button" onClick={() => useEditor.setState({ recorder: true })}><Icon name="mic" size={16} />Record</button>
      </div>
    </div>
  );
}

// Compound clips keep their own timelines, so the whole project is searched.
function inUse(project, id) {
  const { materials, ...rest } = project;
  const nested = Object.values(materials).filter((m) => m.timeline);
  return JSON.stringify([rest.tracks, rest.compoundStack, nested]).includes(`"${id}"`);
}

function removeMaterials(ids) {
  const { project, commit } = useEditor.getState();
  const clips = project.tracks.flatMap((t) => t.segments).filter((s) => ids.includes(s.materialId)).map((s) => s.id);
  let next = clips.length ? ops.deleteSegments(project, clips) : project;
  const kept = ids.filter((id) => inUse(next, id));
  next = { ...next, materials: Object.fromEntries(Object.entries(next.materials).filter(([id]) => !ids.includes(id) || kept.includes(id))) };
  commit(next, { label: "Delete media" });
  if (kept.length) useEditor.getState().showToast("Media used inside a compound clip was kept.");
}

async function relink(material) {
  const [file] = (await bridge.media.import()) || [];
  if (!file) return;
  const s = useEditor.getState();
  if (file.error || file.kind !== material.kind) return s.showToast(file.error || `Choose ${material.kind === "audio" ? "an audio" : `a ${material.kind}`} file.`);
  const { name: _keep, ...fresh } = file;
  s.updateMaterial(material.id, { ...fresh, missing: false, proxyPath: null });
  s.loadMediaInfo(useEditor.getState().project.materials[material.id]);
}
