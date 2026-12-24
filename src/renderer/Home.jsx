import { useEffect, useState } from "react";
import { useEditor } from "./store.js";
import { bridge } from "./bridge.js";
import { Icon } from "./components/Icon.jsx";
import { US, formatTimecode } from "../engine/project.js";

const TOOLS = [
  { id: "captions", title: "Auto captions", desc: "Speech to subtitles, on your Mac" },
  { id: "tts", title: "Text to speech", desc: "Turn a script into a voiceover" },
  { id: "removebg", title: "Remove background", desc: "Cut people out of any clip" },
];

export function Home() {
  const newProject = useEditor((s) => s.newProject);
  const openProject = useEditor((s) => s.openProject);
  const [projects, setProjects] = useState([]);
  const [nav, setNav] = useState("home");
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(null);

  const refresh = () => bridge.project.list().then((list) => setProjects(list || []));
  useEffect(() => {
    refresh();
    return bridge.on?.("menu:new-project", () => newProject()) || undefined;
  }, []);

  const shown = projects.filter((p) => !query || p.name.toLowerCase().includes(query.toLowerCase()));

  const startWith = async (tool) => {
    newProject();
    useEditor.getState().set({ leftTab: tool === "captions" ? "captions" : tool === "tts" ? "text" : "media", leftSub: tool === "tts" ? "tts" : null });
  };

  return (
    <>
      <div className="topbar">
        <div className="brand"><Logo /> Openedit</div>
        <div className="title" />
        <button className="iconbtn" title="Settings"><Icon name="settings" /></button>
      </div>
      <div className="home">
        <div className="home-nav">
          <button className={nav === "home" ? "on" : ""} onClick={() => setNav("home")}><Icon name="home" /> Home</button>
          <button className={nav === "projects" ? "on" : ""} onClick={() => setNav("projects")}><Icon name="folder" /> Projects</button>
          <button className={nav === "templates" ? "on" : ""} onClick={() => setNav("templates")}><Icon name="templates" /> Templates</button>
        </div>
        <div className="home-main">
          {nav === "home" && (
            <div className="hero">
              <div className="create" onClick={() => newProject()}>
                <div className="big"><Icon name="plus" size={22} /> Create project</div>
                <div style={{ color: "var(--text-2)" }}>Start editing: import clips, add text, effects and music.</div>
              </div>
              {TOOLS.map((tool) => (
                <div key={tool.id} className="tool" onClick={() => startWith(tool.id)}>
                  <Icon name={tool.id === "captions" ? "captions" : tool.id === "tts" ? "voice" : "ai"} size={22} />
                  <div className="t">{tool.title}</div>
                  <div className="d">{tool.desc}</div>
                </div>
              ))}
            </div>
          )}
          {nav === "templates" ? (
            <div className="empty">Templates you save from a project appear here.</div>
          ) : (
            <>
              <div className="projects-h">
                <h2>Projects ({projects.length})</h2>
                <input className="search" style={{ width: 220, marginBottom: 0 }} placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              {shown.length === 0 ? (
                <div className="empty">No projects yet. Create one to get started.</div>
              ) : (
                <div className="pgrid">
                  {shown.map((p) => (
                    <div key={p.id} className="pcard" onClick={() => openProject(p.id)} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, project: p }); }}>
                      <div className="pthumb">
                        {p.cover ? <img src={p.cover} alt="" /> : <Icon name="media" size={26} />}
                        <button className="iconbtn pmenu" onClick={(e) => { e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, project: p }); }}><Icon name="more" /></button>
                      </div>
                      <div className="pname">{p.name}</div>
                      <div className="pmeta">{new Date(p.updatedAt).toLocaleString()} · {p.duration ? formatTimecode(p.duration, 30).slice(3, 8) : "0:00"}</div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {menu && (
        <div className="modal-bg" style={{ background: "transparent" }} onClick={() => setMenu(null)}>
          <div className="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
            <button onClick={() => { openProject(menu.project.id); setMenu(null); }}>Open</button>
            <button onClick={async () => {
              const name = prompt("Rename project", menu.project.name);
              if (name) await bridge.project.rename?.(menu.project.id, name);
              setMenu(null); refresh();
            }}>Rename</button>
            {bridge.project.duplicate && <button onClick={async () => { await bridge.project.duplicate(menu.project.id); setMenu(null); refresh(); }}>Duplicate</button>}
            <hr />
            <button onClick={async () => { await bridge.project.delete(menu.project.id); setMenu(null); refresh(); }}>Delete</button>
          </div>
        </div>
      )}
    </>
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
