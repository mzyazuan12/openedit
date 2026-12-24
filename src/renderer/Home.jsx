// Home window: navigation column on the left; on the right the create banner,
// local AI shortcuts and the projects list (folders, search, sort, filter,
// multi-select, Trash, import).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "./store.js";
import { bridge } from "./bridge.js";
import { US } from "../engine/project.js";
import { homeApi } from "./home/api.js";
import { HomeIcon } from "./home/icons.jsx";
import { PopMenu, Confirm, NameDialog, Modal, Button } from "./home/ui.jsx";
import { ProjectGrid, ProjectList } from "./home/ProjectViews.jsx";
import { TrashDialog } from "./home/TrashDialog.jsx";
import { CapCutImport, ImportReport } from "./home/CapCutImport.jsx";
import { SORTS, FILTERS, visibleProjects, visibleFolders, folderPath, rectsTouch } from "./home/listing.js";
import { SettingsDialog } from "./settings/SettingsDialog.jsx";
import { installSettingsEffects } from "./settings/effects.js";
import { useSettings } from "./settings/settingsStore.js";
import "./home/home.css";

installSettingsEffects();

const RATIO_CHIPS = [["original", "Original"], ["16:9", "16:9"], ["9:16", "9:16"]];
const MORE_RATIOS = ["4:3", "2.35:1", "21:9", "1.85:1", "2:1", "3:4", "5.8\"", "4:5", "1:1"];

const TOOLS = [
  { id: "captions", icon: "captions", title: "Auto captions", desc: "Turn speech into subtitles on your Mac" },
  { id: "tts", icon: "voice", title: "Text to speech", desc: "Turn a script into a voiceover" },
  { id: "removebg", icon: "cutout", title: "Remove background", desc: "Import a clip, then cut the person out" },
];

const NONE = new Set();

function stored(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

// TemplatesPage: component shown under the Templates item (from the library).
export function Home({ TemplatesPage = null }) {
  const [data, setData] = useState({ projects: [], folders: [] });
  const [loaded, setLoaded] = useState(false);
  const [nav, setNav] = useState("home");
  const [folderId, setFolderId] = useState(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [view, setView] = useState(() => stored("oe.home.view", "grid"));
  const [sort, setSort] = useState(() => stored("oe.home.sort", "modified"));
  const [reversed, setReversed] = useState(false);
  const [filter, setFilter] = useState("all");
  const [selection, setSelection] = useState(NONE);
  const [menu, setMenu] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [ratio, setRatio] = useState("original");
  const [pinned, setPinned] = useState(false);
  const [band, setBand] = useState(null);
  const saving = useEditor((s) => s.saving);
  const bannerRef = useRef(null);
  const scrollRef = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const next = await homeApi.list();
      setData({ projects: next.projects || [], folders: next.folders || [] });
    } catch (error) {
      useEditor.getState().showToast(`Could not list projects: ${error.message}`);
    }
    setLoaded(true);
  }, []);

  // Runs again when a save that was still going on leaves the editor.
  useEffect(() => { if (!saving) refresh(); }, [saving, refresh]);
  useEffect(() => bridge.on?.("menu:new-project", () => create()) || undefined, [ratio, folderId]);
  useEffect(() => { localStorage.setItem("oe.home.view", view); }, [view]);
  useEffect(() => { localStorage.setItem("oe.home.sort", sort); }, [sort]);
  useEffect(() => setSelection(NONE), [folderId, nav]);

  useEffect(() => {
    const node = bannerRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setPinned(!entry.isIntersecting), { root: scrollRef.current });
    observer.observe(node);
    return () => observer.disconnect();
  }, [nav]);

  const options = { folderId, query, filter, sort, reversed };
  const projects = useMemo(() => visibleProjects(data.projects, options), [data, folderId, query, filter, sort, reversed]);
  const folders = useMemo(() => visibleFolders(data.folders, options), [data, folderId, query, filter, sort, reversed]);
  const crumbs = folderPath(data.folders, folderId);

  // A folder that was deleted elsewhere must not stay open.
  useEffect(() => {
    if (loaded && folderId && !data.folders.some((f) => f.id === folderId)) setFolderId(null);
  }, [data, folderId, loaded]);

  const guard = async (work) => {
    try {
      await work();
    } catch (error) {
      useEditor.getState().showToast(error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
    }
    await refresh();
  };

  // ------------------------------------------------------------------ actions
  function create(extra = {}) {
    const fps = useSettings.getState().values.defaultFps;
    useEditor.getState().newProject({ ratio, fps, ...extra });
    if (folderId) homeApi.move({ projectIds: [useEditor.getState().project.id] }, folderId).catch(() => {});
  }

  const startWith = async (tool) => {
    create();
    const state = useEditor.getState();
    if (tool === "captions") state.set({ leftTab: "captions", leftSub: null });
    else if (tool === "tts") state.set({ leftTab: "text", leftSub: "tts" });
    else {
      state.set({ leftTab: "media", leftSub: null });
      const [first] = (await state.importMedia()) || [];
      if (first && (first.kind === "video" || first.kind === "image")) useEditor.getState().addToTimeline(first.id);
    }
  };

  const open = (id) => useEditor.getState().openProject(id).catch((e) => useEditor.getState().showToast(`Could not open: ${e.message}`));

  const askDelete = (ids) => {
    if (!ids.length) return;
    setDialog({
      type: "confirm",
      title: "Move to Trash?",
      message: "Items moved to Trash will appear here and be deleted after 30 days.",
      onOk: () => guard(async () => {
        await homeApi.trash(ids);
        setSelection(NONE);
      }),
    });
  };

  const askDeleteFolder = (folder) => setDialog({
    type: "confirm",
    title: "Delete folder?",
    message: `"${folder.name}" is removed. Anything inside it moves up one level.`,
    onOk: () => guard(() => homeApi.deleteFolder(folder.id)),
  });

  const newFolder = () => setDialog({
    type: "name", title: "New folder", initial: "New folder",
    onSubmit: (name) => guard(() => homeApi.createFolder(name, folderId)),
  });

  const askMove = (items) => setDialog({ type: "move", items });

  const moveTo = (items, target) => guard(async () => {
    await homeApi.move(items, target);
    setSelection(NONE);
  });

  const importOpenedit = () => guard(async () => {
    const result = await homeApi.importProjects(folderId);
    if (result.canceled) return;
    if (result.failed.length) setDialog({ type: "report", ...result });
    else useEditor.getState().showToast(`Imported ${result.imported.length} project${result.imported.length === 1 ? "" : "s"}`);
  });

  const toggle = (id) => setSelection((old) => {
    const next = new Set(old);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const clickProject = (event, project) => {
    if (event.shiftKey && selection.size) {
      const ids = projects.map((p) => p.id);
      const last = ids.indexOf([...selection].pop());
      const at = ids.indexOf(project.id);
      const range = ids.slice(Math.min(last, at), Math.max(last, at) + 1);
      setSelection((old) => new Set([...old, ...range]));
    } else if (selection.size || event.metaKey || event.ctrlKey || event.shiftKey) toggle(project.id);
    else open(project.id);
  };

  const projectMenu = (event, project) => {
    event.preventDefault();
    event.stopPropagation();
    const many = selection.has(project.id) && selection.size > 1;
    const ids = many ? [...selection] : [project.id];
    setMenu({
      x: event.clientX, y: event.clientY,
      items: [
        { label: "Rename", disabled: many, onClick: () => setRenaming(project.id) },
        "-",
        { label: "Duplicate", onClick: () => guard(() => homeApi.duplicate(ids)) },
        { label: "Move to folder", onClick: () => askMove({ projectIds: ids }) },
        ...(project.path && bridge.app?.reveal ? [{ label: "Show in Finder", disabled: many, onClick: () => bridge.app.reveal(`${project.path}/project.json`) }] : []),
        { label: "Delete", shortcut: "⌫", onClick: () => askDelete(ids) },
      ],
    });
  };

  const folderMenu = (event, folder) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      x: event.clientX, y: event.clientY,
      items: [
        { label: "Rename", onClick: () => setDialog({ type: "name", title: "Rename", initial: folder.name, onSubmit: (name) => guard(() => homeApi.renameFolder(folder.id, name)) }) },
        "-",
        { label: "Move to folder", onClick: () => askMove({ folderIds: [folder.id] }) },
        { label: "Delete", onClick: () => askDeleteFolder(folder) },
      ],
    });
  };

  const commitRename = (id, name) => {
    setRenaming(null);
    const current = data.projects.find((p) => p.id === id);
    if (name && name.trim() && current && name.trim() !== current.name) guard(() => homeApi.rename(id, name.trim()));
  };

  const dropOn = (target, event) => {
    const id = event.dataTransfer.getData("application/x-openedit-project");
    if (!id) return;
    event.preventDefault();
    moveTo({ projectIds: selection.has(id) ? [...selection] : [id] }, target);
  };

  useEffect(() => {
    const onKey = (event) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || dialog || menu) return;
      if ((event.key === "Backspace" || event.key === "Delete") && selection.size) {
        event.preventDefault();
        askDelete([...selection]);
      } else if (event.key === "Escape") setSelection(NONE);
      else if ((event.metaKey || event.ctrlKey) && event.key === "a" && nav === "home") {
        event.preventDefault();
        setSelection(new Set(projects.map((p) => p.id)));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Drag on empty space selects the cards the rectangle touches.
  const startBand = (event) => {
    if (event.button !== 0 || event.target.closest("[data-item], button, input, select, .hm-banner, .hm-tool")) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const keep = event.metaKey || event.shiftKey ? selection : NONE;
    let moved = false;
    const move = (e) => {
      if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < 5) return;
      moved = true;
      const rect = { left: Math.min(startX, e.clientX), top: Math.min(startY, e.clientY), right: Math.max(startX, e.clientX), bottom: Math.max(startY, e.clientY) };
      setBand(rect);
      const hit = new Set(keep);
      for (const node of scrollRef.current.querySelectorAll("[data-project]")) {
        if (rectsTouch(rect, node.getBoundingClientRect())) hit.add(node.dataset.project);
      }
      setSelection(hit);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (!moved && !keep.size) setSelection(NONE);
      setBand(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const popFrom = (event, items, width) => {
    const box = event.currentTarget.getBoundingClientRect();
    setMenu({ x: box.left, y: box.bottom + 4, items, width });
  };

  const viewProps = {
    projects, folders, data, selection, renaming,
    onClick: clickProject, onToggle: toggle, onMenu: projectMenu, onRename: commitRename,
    onOpenFolder: (id) => { setQuery(""); setFolderId(id); }, onFolderMenu: folderMenu, onDropFolder: dropOn,
    onSelectAll: () => setSelection(selection.size === projects.length ? NONE : new Set(projects.map((p) => p.id))),
    sort, reversed,
    onSortModified: () => {
      if (sort === "modified") setReversed((v) => !v);
      else { setSort("modified"); setReversed(false); }
    },
  };

  return (
    <div className="hm-root">
      <aside className="hm-nav">
        <div className="hm-nav-top"><Logo /><span>Openedit</span></div>
        <nav>
          <NavItem icon="home" label="Home" on={nav === "home"} onClick={() => { setNav("home"); setFolderId(null); }} />
          <NavItem icon="templates" label="Templates" on={nav === "templates"} onClick={() => setNav("templates")} />
        </nav>
      </aside>

      <main className="hm-content">
        <div className="hm-drag" />
        <div className="hm-winbuttons">
          <button title="Settings" onClick={(e) => popFrom(e, [
            { label: "Settings", onClick: () => setDialog({ type: "settings" }) },
            "-",
            { label: "Version (0.1.0)", disabled: true },
          ], 160)}>
            <HomeIcon name="settings" />
          </button>
        </div>

        {nav === "templates" ? (
          <div className="hm-scroll">{TemplatesPage ? <TemplatesPage /> : <div className="hm-empty"><p>Templates you save from a project appear here.</p></div>}</div>
        ) : (
          <>
            {pinned && (
              <div className="hm-pinned">
                <button className="hm-banner small" onClick={() => create()}>
                  <span className="hm-banner-plus"><HomeIcon name="plus" size={14} stroke={2.2} /></span>Create project
                </button>
              </div>
            )}
            <div className="hm-scroll" ref={scrollRef} onPointerDown={startBand}>
              <div className="hm-ratios">
                <span>Aspect ratio:</span>
                {RATIO_CHIPS.map(([id, label]) => (
                  <button key={id} className={`hm-chip ${ratio === id ? "on" : ""}`} onClick={() => setRatio(id)}>
                    {id !== "original" && <i className={`hm-glyph r${id.replace(":", "-")}`} />}{label}
                  </button>
                ))}
                <button className={`hm-chip ${MORE_RATIOS.includes(ratio) ? "on" : ""}`} onClick={(e) => popFrom(e, MORE_RATIOS.map((r) => ({ label: r, checked: ratio === r, onClick: () => setRatio(r) })))}>
                  {MORE_RATIOS.includes(ratio) ? ratio : "More"} <HomeIcon name="chevronDown" size={12} />
                </button>
              </div>

              <button ref={bannerRef} className="hm-banner" onClick={() => create()}>
                <span className="hm-banner-plus"><HomeIcon name="plus" size={20} stroke={2} /></span>
                Create project
              </button>

              <div className="hm-tools">
                {TOOLS.map((tool) => (
                  <button key={tool.id} className="hm-tool" onClick={() => startWith(tool.id)}>
                    <span className="hm-tool-icon"><HomeIcon name={tool.icon} size={24} /></span>
                    <span className="hm-tool-title">{tool.title}</span>
                    <span className="hm-tool-desc">{tool.desc}</span>
                  </button>
                ))}
              </div>

              <div className="hm-projects-h">
                <h2>{crumbs.length ? (
                  <>
                    <button className="hm-crumb" onClick={() => setFolderId(null)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => dropOn(null, e)}>Projects</button>
                    {crumbs.map((f, i) => (
                      <span key={f.id}>
                        <HomeIcon name="chevronRight" size={12} />
                        <button className="hm-crumb" disabled={i === crumbs.length - 1} onClick={() => setFolderId(f.id)}>{f.name}</button>
                      </span>
                    ))}
                  </>
                ) : `Projects (${data.projects.length})`}</h2>
                <button className="hm-hbtn import" title="Import a project" onClick={(e) => popFrom(e, [
                  { label: "Openedit project…", onClick: importOpenedit },
                  ...(homeApi.capcut ? [{ label: "CapCut drafts…", onClick: () => setDialog({ type: "capcut" }) }] : []),
                ], 160)}>
                  <HomeIcon name="import" size={12} /> Import
                </button>
                <span className="hm-grow" />
                {searchOpen || query ? (
                  <div className="hm-search">
                    <HomeIcon name="search" size={14} />
                    <input autoFocus placeholder="Search projects" maxLength={100} value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onBlur={() => !query && setSearchOpen(false)}
                      onKeyDown={(e) => e.key === "Escape" && (setQuery(""), setSearchOpen(false))} />
                    {query && <button title="Clear" onClick={() => setQuery("")}><HomeIcon name="close" size={12} /></button>}
                  </div>
                ) : (
                  <button className="hm-icon24" title="Search" onClick={() => setSearchOpen(true)}><HomeIcon name="search" /></button>
                )}
                <button className={`hm-view ${filter !== "all" ? "active" : ""}`} title="Filter" onClick={(e) => popFrom(e, FILTERS.map(([id, label]) => ({ label, checked: filter === id, onClick: () => setFilter(id) })))}>
                  <HomeIcon name="filter" /><HomeIcon name="chevronDown" size={10} />
                </button>
                <button className="hm-view" title="Sort by" onClick={(e) => popFrom(e, SORTS.map(([id, label]) => ({ label, checked: sort === id, onClick: () => { setSort(id); setReversed(false); } })))}>
                  <HomeIcon name="sort" /><HomeIcon name="chevronDown" size={10} />
                </button>
                <button className="hm-view" title="View" onClick={(e) => popFrom(e, [["grid", "Grid"], ["list", "List"]].map(([id, label]) => ({ label, checked: view === id, onClick: () => setView(id) })), 90)}>
                  <HomeIcon name={view} /><HomeIcon name="chevronDown" size={10} />
                </button>
                <button className="hm-hbtn" title="New folder" onClick={newFolder}><HomeIcon name="folderPlus" size={14} /><span>New folder</span></button>
                <button className="hm-hbtn" title="Trash" onClick={() => setDialog({ type: "trash" })}><HomeIcon name="trash" size={14} /><span>Trash</span></button>
              </div>

              {loaded && !projects.length && !folders.length ? (
                <div className="hm-empty">
                  <EmptyArt search={Boolean(query) || filter !== "all"} />
                  <p>{query || filter !== "all" ? "No related projects found" : folderId ? "This folder is empty." : "Project edited will be saved automatically. Start creating your own videos!"}</p>
                </div>
              ) : view === "list" ? <ProjectList {...viewProps} /> : <ProjectGrid {...viewProps} />}
            </div>
          </>
        )}

        {selection.size > 0 && (
          <div className="hm-selbar">
            <button className="hm-check on" title="Clear selection" onClick={() => setSelection(NONE)}><HomeIcon name="check" size={10} stroke={2.4} /></button>
            <b>{selection.size} selected</b>
            <i />
            <button title="Move to folder" onClick={() => askMove({ projectIds: [...selection] })}><HomeIcon name="folder" /></button>
            <button title="Delete" onClick={() => askDelete([...selection])}><HomeIcon name="trash" /></button>
            <button title="Quit" onClick={() => setSelection(NONE)}><HomeIcon name="close" /></button>
          </div>
        )}
      </main>

      {band && <div className="hm-band" style={{ left: band.left, top: band.top, width: band.right - band.left, height: band.bottom - band.top }} />}
      {menu && <PopMenu {...menu} onClose={() => setMenu(null)} />}
      {dialog?.type === "confirm" && <Confirm {...dialog} onClose={() => setDialog(null)} />}
      {dialog?.type === "name" && <NameDialog {...dialog} onClose={() => setDialog(null)} />}
      {dialog?.type === "move" && <MoveDialog items={dialog.items} folders={data.folders} current={folderId} onMove={moveTo} onClose={() => setDialog(null)} />}
      {dialog?.type === "trash" && <TrashDialog onClose={() => { setDialog(null); refresh(); }} />}
      {dialog?.type === "capcut" && <CapCutImport folderId={folderId} onClose={() => setDialog(null)} onDone={(result) => { setDialog({ type: "report", ...result }); refresh(); }} />}
      {dialog?.type === "report" && <ImportReport {...dialog} onClose={() => setDialog(null)} />}
      {dialog?.type === "settings" && <SettingsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function NavItem({ icon, label, on, onClick }) {
  return (
    <button className={`hm-navitem ${on ? "on" : ""}`} onClick={onClick}>
      <HomeIcon name={icon} stroke={on ? 1.8 : 1.3} />
      <span>{label}</span>
    </button>
  );
}

function MoveDialog({ items, folders, current, onMove, onClose }) {
  const [target, setTarget] = useState(current);
  const moving = new Set(items.folderIds || []);
  // Folders in tree order, leaving out the ones being moved and their children.
  const rows = [];
  const walk = (parent, depth) => {
    for (const f of folders.filter((x) => (x.parentId || null) === parent && !moving.has(x.id))) {
      rows.push([f, depth]);
      walk(f.id, depth + 1);
    }
  };
  walk(null, 1);
  return (
    <Modal title="Move to folder" width={320} onClose={onClose}>
      <div className="hm-move">
        <button className={target === null ? "on" : ""} onClick={() => setTarget(null)}><HomeIcon name="folder" /> Projects</button>
        {rows.map(([f, depth]) => (
          <button key={f.id} className={target === f.id ? "on" : ""} style={{ paddingLeft: 8 + depth * 16 }} onClick={() => setTarget(f.id)}>
            <HomeIcon name="folder" /> {f.name}
          </button>
        ))}
      </div>
      <div className="hm-move-buttons">
        <Button onClick={onClose}>Cancel</Button>
        <Button primary onClick={() => { onClose(); onMove(items, target); }}>OK</Button>
      </div>
    </Modal>
  );
}

function EmptyArt({ search }) {
  return search ? (
    <svg width="66" height="66" viewBox="0 0 66 66" fill="none" stroke="#4f4f4f" strokeWidth="2" aria-hidden="true">
      <circle cx="29" cy="29" r="18" /><path d="m42 42 13 13M22 29h14" strokeLinecap="round" />
    </svg>
  ) : (
    <svg width="100" height="66" viewBox="0 0 100 66" fill="none" stroke="#4f4f4f" strokeWidth="2" aria-hidden="true">
      <rect x="14" y="8" width="72" height="48" rx="6" /><path d="M14 20h72M24 8l6 12M42 8l6 12M60 8l6 12" />
      <path d="M44 30v18l15-9z" fill="#4f4f4f" />
    </svg>
  );
}

export function Logo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="6" fill="var(--accent)" />
      <path d="M9 7.5v9l7.5-4.5z" fill="white" />
    </svg>
  );
}

export const _US = US;
