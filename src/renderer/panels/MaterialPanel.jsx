import { useMemo, useState } from "react";
import { useEditor } from "../store.js";
import { Icon } from "../components/Icon.jsx";
import { listEffects } from "../registry.js";
import { US, formatTimecode, createMaterial } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { AiActions } from "./AiActions.jsx";
import { parseSubtitles } from "../../engine/subtitles.js";
import { SOUND_EFFECTS, renderSoundEffect } from "../../engine/sfx.js";

const TABS = [
  ["media", "Media", "media"],
  ["audio", "Audio", "audio"],
  ["text", "Text", "text"],
  ["stickers", "Stickers", "sticker"],
  ["effects", "Effects", "effects"],
  ["transitions", "Transitions", "transitions"],
  ["filters", "Filters", "filters"],
  ["adjustment", "Adjustment", "adjust"],
  ["templates", "Templates", "templates"],
];

const SUBS = {
  media: [["import", "Import"], ["favorites", "Favorites"], ["library", "Library"]],
  audio: [["music", "Music"], ["sfx", "Sound effects"], ["extract", "Extract audio"], ["record", "Recordings"]],
  text: [["add", "Add text"], ["effects", "Effects"], ["presets", "Text templates"], ["auto", "Auto captions"], ["import", "Local captions"], ["lyrics", "Auto lyrics"], ["tts", "Text to speech"]],
  stickers: [["emoji", "Stickers"], ["shapes", "Shapes"]],
  effects: null,
  transitions: null,
  captions: [["import", "Add captions"], ["auto", "Auto captions"], ["lyrics", "Auto lyrics"]],
  filters: null,
  adjustment: [["custom", "Adjust"], ["lut", "LUT"]],
  templates: [["mine", "My templates"]],
};

function dragData(event, payload) {
  event.dataTransfer.setData("application/x-openedit", JSON.stringify(payload));
  event.dataTransfer.effectAllowed = "copy";
}

export function MaterialPanel() {
  const tab = useEditor((s) => s.leftTab);
  const sub = useEditor((s) => s.leftSub);
  const setTab = (id) => useEditor.setState({ leftTab: id, leftSub: null });
  const effectGroups = useMemo(() => groups(tab), [tab]);
  const subs = SUBS[tab] || effectGroups.map((g) => [g, g]);
  const active = sub && subs.some(([id]) => id === sub) ? sub : subs[0]?.[0];

  return (
    <div className="pane mpane">
      <div className="mtabs">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={`mtab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>
            <Icon name={icon} />{label}
          </button>
        ))}
      </div>
      <div className="mbody">
        <div className="msub">
          {subs.map(([id, label]) => <button key={id} className={active === id ? "on" : ""} onClick={() => useEditor.setState({ leftSub: id })}>{label}</button>)}
        </div>
        <div className="mcontent">
          {tab === "media" && <MediaTab sub={active} />}
          {tab === "audio" && <AudioTab sub={active} />}
          {tab === "text" && (["auto", "import", "lyrics"].includes(active) ? <CaptionsTab sub={active} /> : <TextTab sub={active} />)}
          {tab === "stickers" && <StickerTab sub={active} />}
          {tab === "effects" && <EffectGrid category="video" group={active} />}
          {tab === "transitions" && <EffectGrid category="transition" group={active} />}
          {tab === "filters" && <EffectGrid category="filter" group={active} />}
          {tab === "captions" && <CaptionsTab sub={active} />}
          {tab === "adjustment" && <AdjustTab sub={active} />}
          {tab === "templates" && <div className="empty">Save a project as a template from the project menu and it appears here.</div>}
        </div>
      </div>
    </div>
  );
}

function groups(tab) {
  const category = { effects: "video", transitions: "transition", filters: "filter" }[tab];
  if (!category) return [];
  const list = listEffects(category).filter((e) => e.id !== "lut");
  const names = [...new Set(list.map((e) => e.group || "All"))];
  return names.length ? names : ["All"];
}

function MediaTab({ sub }) {
  const project = useEditor((s) => s.project);
  const importMedia = useEditor((s) => s.importMedia);
  const addToTimeline = useEditor((s) => s.addToTimeline);
  const mediaInfo = useEditor((s) => s.mediaInfo);
  const [query, setQuery] = useState("");
  const items = Object.values(project.materials).filter((m) => m.imported && (!query || (m.name || "").toLowerCase().includes(query.toLowerCase()))).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  const used = new Set(project.tracks.flatMap((t) => t.segments.map((s) => s.materialId)));
  if (sub === "library") return <LibraryTab />;
  const shown = sub === "favorites" ? items.filter((m) => m.favorite) : items;
  if (!items.length && sub !== "favorites") {
    return (
      <>
        <button className="import-big" onClick={importMedia}>
          <span className="row1"><span className="plus"><Icon name="plus" size={12} stroke={2.4} /></span>Import</span>
          <span className="hint">Drag and drop videos, photos, and audio files here</span>
        </button>
        <div className="create-h">No media? Create with these tools</div>
        <div className="create-row">
          <button onClick={() => useEditor.setState({ leftTab: "text", leftSub: "tts" })}><Icon name="text" size={18} />Text to speech</button>
          <button onClick={() => useEditor.setState({ leftTab: "audio", leftSub: "record" })}><Icon name="mic" size={18} />Record</button>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="mtoolbar">
        <button className="pill" onClick={importMedia}><Icon name="plus" size={13} stroke={2.4} />Import</button>
        <input className="search" placeholder="Search material" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="section-h">All</div>
      <div className="mgrid">
        {shown.map((m) => (
          <div key={m.id} className="tile" draggable onDragStart={(e) => dragData(e, { materialId: m.id })} onDoubleClick={() => addToTimeline(m.id)}>
            <div className="thumb">
              {mediaInfo[m.id]?.thumbnails?.[0] ? <img src={mediaInfo[m.id].thumbnails[Math.floor(mediaInfo[m.id].thumbnails.length / 3)]} alt="" /> : m.kind === "image" && m.url ? <img src={m.url} alt="" /> : <Icon name={m.kind === "audio" ? "audio" : "media"} size={22} />}
              {m.duration ? <span className="badge">{formatTimecode(m.duration, 30).slice(3, 8)}</span> : null}
              <button className={`fav ${m.favorite ? "on" : ""}`} title={m.favorite ? "Remove from favorites" : "Add to favorites"} onClick={(e) => { e.stopPropagation(); useEditor.getState().updateMaterial(m.id, { favorite: !m.favorite }); }}>★</button>
              {used.has(m.id) && <span className="badge" style={{ left: 4, right: "auto" }}>Added</span>}
              <span className="add" onClick={(e) => { e.stopPropagation(); addToTimeline(m.id); }}>+</span>
            </div>
            <div className="label">{m.name}</div>
          </div>
        ))}
      </div>
    </>
  );
}

// Built-in stills: solid colours and gradients made on the fly.
function LibraryTab() {
  const s = useEditor();
  const colors = ["#000000", "#ffffff", "#ff4d4d", "#ffb84d", "#ffe14d", "#4dff88", "#4dd2ff", "#7c6cff", "#ff4dd2", "#222831"];
  const add = (color) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1920, 1080);
    const url = canvas.toDataURL("image/png");
    const material = createMaterial("image", { name: `Color ${color}`, url, path: url, width: 1920, height: 1080, imported: true, addedAt: Date.now() });
    const project = ops.addMaterial(s.project, material);
    const r = ops.addClip(project, material.id, { duration: 3 * US });
    s.commit(r.project, { label: "Add color", select: [r.segmentId] });
  };
  return (
    <>
      <div className="section-h">Solid colors</div>
      <div className="mgrid">
        {colors.map((c) => (
          <div key={c} className="tile" onClick={() => add(c)}>
            <div className="thumb" style={{ background: c }} />
            <div className="label">{c}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function AudioTab({ sub }) {
  const project = useEditor((s) => s.project);
  const importMedia = useEditor((s) => s.importMedia);
  const addToTimeline = useEditor((s) => s.addToTimeline);
  const s = useEditor();
  if (sub === "tts") return <AiActions mode="tts-new" />;
  if (sub === "record") return <AiActions mode="record" />;
  if (sub === "sfx") return <SoundEffects />;
  if (sub === "extract") {
    const videos = Object.values(project.materials).filter((m) => m.kind === "video" && m.hasAudio !== false);
    return (
      <>
        <div className="section-h">Extract audio from a video</div>
        <div className="mgrid">
          {videos.map((m) => (
            <div key={m.id} className="tile" onClick={() => {
              const audio = createMaterial("audio", { name: `${m.name} (audio)`, path: m.path, url: m.url, duration: m.duration, imported: true, addedAt: Date.now() });
              s.commit(ops.addMaterial(s.project, audio), { label: "Extract audio" });
              addToTimeline(audio.id);
            }}>
              <div className="thumb"><Icon name="audio" size={22} /></div>
              <div className="label">{m.name}</div>
            </div>
          ))}
        </div>
        {!videos.length && <div className="empty">Import a video first.</div>}
      </>
    );
  }
  const items = Object.values(project.materials).filter((m) => m.kind === "audio" && m.imported);
  return (
    <>
      <button className="import-drop" style={{ width: "100%", marginBottom: 12 }} onClick={importMedia}><Icon name="plus" size={20} /><span>Import music or sounds</span></button>
      {items.map((m) => (
        <div key={m.id} className="row" style={{ gridTemplateColumns: "28px 1fr auto", cursor: "pointer" }} draggable onDragStart={(e) => dragData(e, { materialId: m.id })} onDoubleClick={() => addToTimeline(m.id)}>
          <Icon name="audio" />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name}</span>
          <button className="iconbtn" onClick={() => addToTimeline(m.id)}><Icon name="plus" /></button>
        </div>
      ))}
    </>
  );
}

export const TEXT_PRESETS = [
  { name: "Default", style: {} },
  { name: "Bold title", style: { bold: true, size: 96 } },
  { name: "Outline", style: { bold: true, color: "#ffffff", stroke: { color: "#000000", width: 6 } } },
  { name: "Yellow pop", style: { bold: true, color: "#ffe14d", stroke: { color: "#000000", width: 8 }, size: 80 } },
  { name: "Label", style: { color: "#111111", background: { color: "#ffffff", opacity: 1, radius: 10, padding: 18 } } },
  { name: "Dark label", style: { color: "#ffffff", background: { color: "#000000", opacity: 0.75, radius: 8, padding: 16 } } },
  { name: "Neon", style: { color: "#ffffff", glow: { color: "#ff4dd2", size: 24 }, bold: true } },
  { name: "Soft shadow", style: { shadow: { color: "#000000", opacity: 0.7, blur: 18, distance: 6, angle: 60 } } },
  { name: "Serif", style: { font: "Georgia, serif", italic: true, size: 72 } },
  { name: "Typewriter", style: { font: "American Typewriter, Courier New, monospace" }, typewriter: true },
  { name: "Caps spaced", style: { case: "upper", letterSpacing: 18, size: 56 } },
  { name: "Red banner", style: { bold: true, color: "#ffffff", background: { color: "#e5383b", opacity: 1, radius: 0, padding: 20 } } },
];

function TextTab({ sub }) {
  const addGenerated = useEditor((s) => s.addGenerated);
  if (sub === "tts") return <AiActions mode="tts-new" />;
  const add = (preset) => addGenerated("text", { name: preset.name, text: preset.name === "Default" ? "Default text" : preset.name, style: preset.style }, { duration: 3 * US });
  const list = sub === "presets" ? TEXT_PRESETS.slice(1, 8) : sub === "effects" ? TEXT_PRESETS.slice(8) : TEXT_PRESETS.slice(0, 1);
  return (
    <div className="mgrid">
      {list.map((p) => (
        <div key={p.name} className="tile" draggable onDragStart={(e) => dragData(e, { generate: { kind: "text", fields: { name: p.name, text: p.name === "Default" ? "Default text" : p.name, style: p.style, typewriter: p.typewriter } } })} onClick={() => add(p)}>
          <div className="thumb" style={{ background: "#2b2b31" }}>
            <span style={{
              fontFamily: p.style.font, fontWeight: p.style.bold ? 700 : 400, fontStyle: p.style.italic ? "italic" : "normal",
              color: p.style.color || "#fff", padding: p.style.background ? "2px 6px" : 0, background: p.style.background ? p.style.background.color : "none",
              WebkitTextStroke: p.style.stroke ? `1px ${p.style.stroke.color}` : undefined, textShadow: p.style.glow ? `0 0 8px ${p.style.glow.color}` : p.style.shadow ? "0 2px 6px #000" : undefined,
              textTransform: p.style.case === "upper" ? "uppercase" : "none", letterSpacing: p.style.letterSpacing ? 2 : 0,
            }}>{p.name === "Default" ? "Aa" : "Text"}</span>
            <span className="add">+</span>
          </div>
          <div className="label">{p.name}</div>
        </div>
      ))}
    </div>
  );
}

const EMOJI = {
  Smileys: "😀 😂 🤣 😍 😎 🤩 🥳 😭 😡 🤯 😱 🥺 😴 🤔 🙄 😬 🤗 😇 🤠 🥶",
  Gestures: "👍 👎 👏 🙌 🙏 💪 👀 👋 🤝 ✌️ 🤞 👉 👈 ☝️ 👇 🫶 ✊ 🤙 💅 🫡",
  Symbols: "❤️ 🔥 ⭐ ✨ 💯 ✅ ❌ ⚡ 💥 💫 🎉 🎊 💡 🔔 📌 🏆 💰 🎯 🚀 💎",
  Nature: "🌈 ☀️ 🌙 ⛅ 🌧️ ❄️ 🌊 🌸 🌹 🍀 🌴 🐶 🐱 🦋 🐝 🦄 🐙 🐧 🦊 🐻",
  Food: "🍕 🍔 🍟 🌮 🍣 🍩 🍪 🎂 🍦 🍓 🍉 🍎 🥑 🍿 ☕ 🧋 🍺 🥂 🍫 🍜",
};

function StickerTab({ sub }) {
  const addGenerated = useEditor((s) => s.addGenerated);
  if (sub === "shapes") {
    const shapes = ["rect", "circle", "triangle", "star", "heart", "arrow"];
    return (
      <div className="mgrid">
        {shapes.map((shape) => (
          <div key={shape} className="tile" onClick={() => addGenerated("sticker", { name: shape, shape, color: "#ffffff" }, { duration: 3 * US })}>
            <div className="thumb"><svg viewBox="0 0 24 24" width="36" height="36"><ShapeGlyph shape={shape} /></svg></div>
            <div className="label">{shape[0].toUpperCase() + shape.slice(1)}</div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <>
      {Object.entries(EMOJI).map(([group, list]) => (
        <div key={group}>
          <div className="section-h">{group}</div>
          <div className="mgrid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(48px, 1fr))" }}>
            {list.split(" ").map((emoji) => (
              <div key={emoji} className="tile" draggable onDragStart={(e) => dragData(e, { generate: { kind: "sticker", fields: { name: emoji, emoji } } })} onClick={() => addGenerated("sticker", { name: emoji, emoji }, { duration: 3 * US })}>
                <div className="thumb" style={{ aspectRatio: "1", fontSize: 26 }}>{emoji}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function ShapeGlyph({ shape }) {
  const p = { fill: "currentColor" };
  if (shape === "circle") return <circle cx="12" cy="12" r="9" {...p} />;
  if (shape === "triangle") return <path d="M12 3l9 17H3z" {...p} />;
  if (shape === "star") return <path d="M12 2l3 7h7l-5.5 4.5 2 7.5-6.5-4.5L5.5 21l2-7.5L2 9h7z" {...p} />;
  if (shape === "heart") return <path d="M12 21C3 14 2 8 6 5.5c2.5-1.5 5 0 6 2 1-2 3.5-3.5 6-2 4 2.5 3 8.5-6 15.5z" {...p} />;
  if (shape === "arrow") return <path d="M2 9h11V4l9 8-9 8v-5H2z" {...p} />;
  return <rect x="3" y="6" width="18" height="12" {...p} />;
}

// Grids for effects, transitions and filters, from the effects library.
function EffectGrid({ category, group }) {
  const s = useEditor();
  const [query, setQuery] = useState("");
  const list = listEffects(category).filter((e) => e.id !== "lut" && (!group || (e.group || "All") === group) && (!query || e.name.toLowerCase().includes(query.toLowerCase())));
  const selected = s.selection[0];
  const apply = (effect) => {
    if (category === "transition") {
      const main = s.project.tracks.find((t) => t.main);
      const seg = main.segments.find((g) => g.id === selected) || main.segments.find((g, i) => i < main.segments.length - 1 && g.start + g.duration >= s.time) || main.segments[0];
      if (!seg || main.segments.indexOf(seg) === main.segments.length - 1) return s.showToast("Put two clips on the main track to add a transition between them.");
      s.update(seg.id, { transition: { id: effect.id, duration: seg.transition?.duration || 500_000 } });
      useEditor.setState({ selection: [seg.id], inspectorTab: "transition" });
      return;
    }
    if (category === "filter") {
      s.addGenerated("filter", { name: effect.name, filterId: effect.id }, { duration: 3 * US });
      return;
    }
    s.addGenerated("effect", { name: effect.name, effectId: effect.id }, { duration: 3 * US });
  };
  return (
    <>
      <input className="search" placeholder={`Search ${category === "video" ? "effects" : category === "transition" ? "transitions" : "filters"}`} value={query} onChange={(e) => setQuery(e.target.value)} />
      {list.length === 0 && <div className="empty">Nothing here yet.</div>}
      <div className="mgrid">
        {list.map((effect, i) => (
          <div key={effect.id} className="tile" draggable
            onDragStart={(e) => dragData(e, category === "transition" ? { transition: effect.id } : { generate: { kind: category === "filter" ? "filter" : "effect", fields: category === "filter" ? { name: effect.name, filterId: effect.id } : { name: effect.name, effectId: effect.id } } })}
            onClick={() => apply(effect)}>
            <div className="thumb" style={{ background: tileGradient(effect.id, i) }}><span className="add">+</span></div>
            <div className="label">{effect.name}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function tileGradient(id, i) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `linear-gradient(135deg, hsl(${h} 45% 35%), hsl(${(h + 60) % 360} 50% 22%))`;
}

function CaptionsTab({ sub }) {
  const s = useEditor();
  if (sub === "auto") return <AiActions mode="captions" />;
  if (sub === "lyrics") return <AiActions mode="lyrics" />;
  if (sub === "import") {
    const onFile = async (file) => {
      const text = await file.text();
      const cues = parseSubtitles(text);
      let project = s.project;
      for (const cue of cues) {
        const material = createMaterial("text", { name: cue.text.slice(0, 30), text: cue.text, caption: true, style: { size: 48, stroke: { color: "#000000", width: 3 } }, transform: { y: 0.7 } });
        project = ops.addMaterial(project, material);
        project = ops.addClip(project, material.id, { at: cue.start, duration: cue.end - cue.start, fields: { transform: { x: 0, y: 0.7, scale: 1, scaleX: 1, scaleY: 1, rotation: 0 } } }).project;
      }
      s.commit(project, { label: "Import captions" });
      s.showToast(`Added ${cues.length} captions.`);
    };
    return (
      <>
      <button className="import-drop" style={{ width: "100%", marginBottom: 10 }} onClick={() => s.addGenerated("text", { name: "Caption", text: "Caption", caption: true, style: { size: 48, stroke: { color: "#000000", width: 3 } } }, { duration: 2 * US })}>
        <Icon name="plus" size={20} /><span>Enter manually</span>
      </button>
      <label className="import-drop" style={{ cursor: "pointer" }}>
        <Icon name="captions" size={22} />
        <span>Import file (SRT, VTT, LRC)</span>
        <input type="file" accept=".srt,.vtt,.lrc,.txt" style={{ display: "none" }} onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} />
      </label>
      </>
    );
  }
  return (
    <button className="import-drop" style={{ width: "100%" }} onClick={() => s.addGenerated("text", { name: "Caption", text: "Caption", caption: true, style: { size: 48, stroke: { color: "#000000", width: 3 } } }, { duration: 2 * US })}>
      <Icon name="plus" size={20} /><span>Add a caption at the playhead</span>
    </button>
  );
}

function AdjustTab({ sub }) {
  const s = useEditor();
  if (sub === "lut") {
    const onFile = async (file) => {
      const text = await file.text();
      s.addGenerated("filter", { name: file.name.replace(/\.cube$/i, ""), filterId: "lut", lut: text }, { duration: 3 * US });
    };
    return (
      <label className="import-drop" style={{ cursor: "pointer" }}>
        <Icon name="filters" size={22} />
        <span>Import a .cube LUT</span>
        <input type="file" accept=".cube" style={{ display: "none" }} onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} />
      </label>
    );
  }
  return (
    <button className="import-drop" style={{ width: "100%" }} onClick={() => s.addGenerated("adjust", { name: "Adjustment" }, { duration: 3 * US })}>
      <Icon name="adjust" size={22} /><span>Add an adjustment layer</span>
      <span style={{ color: "var(--text-3)", fontSize: 11 }}>Color changes for everything below it</span>
    </button>
  );
}

function SoundEffects() {
  const s = useEditor();
  const [busy, setBusy] = useState(null);
  const preview = async (fx) => {
    const { url } = await renderSoundEffect(fx.id);
    new Audio(url).play();
  };
  const add = async (fx) => {
    setBusy(fx.id);
    const { url, duration } = await renderSoundEffect(fx.id);
    const material = createMaterial("audio", { name: fx.name, url, path: url, duration, imported: true, addedAt: Date.now(), sfx: fx.id });
    const project = ops.addMaterial(s.project, material);
    const r = ops.addClip(project, material.id, { at: s.time });
    s.commit(r.project, { label: "Add sound effect", select: [r.segmentId] });
    setBusy(null);
  };
  const groups = [...new Set(SOUND_EFFECTS.map((f) => f.group))];
  return groups.map((g) => (
    <div key={g}>
      <div className="section-h">{g}</div>
      {SOUND_EFFECTS.filter((f) => f.group === g).map((fx) => (
        <div key={fx.id} className="row" style={{ gridTemplateColumns: "28px 1fr auto" }}>
          <button className="iconbtn" title="Preview" onClick={() => preview(fx)}><Icon name="play" size={12} /></button>
          <span>{fx.name}</span>
          <button className="iconbtn" disabled={busy === fx.id} onClick={() => add(fx)}><Icon name="plus" /></button>
        </div>
      ))}
    </div>
  ));
}
