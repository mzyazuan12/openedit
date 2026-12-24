// The left panel: icon tabs, a list of sections, and the cards of the one
// that is open.

import { useMemo, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { Icon } from "../components/Icon.jsx";
import { TabStrip } from "../components/TabStrip.jsx";
import { listEffects } from "../registry.js";
import { US, createMaterial } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { NewSpeech } from "./NewSpeech.jsx";
import { SOUND_EFFECTS, renderSoundEffect } from "../../engine/sfx.js";
import { TextMaterial } from "../text/TextMaterial.jsx";
import { MusicBeds, extractAudio } from "../audio/index.js";
import { AdjustPresets } from "../color/index.js";
import { AnimatedStickers, LibraryTab, LocalStickers, MyPresetsTab, ShapeStickers, TemplatesTab } from "../library/index.js";
import { MediaTab } from "../material/MediaTab.jsx";
import { EffectGrid } from "../material/EffectGrid.jsx";
import { dragData } from "../material/drag.js";

const TABS = [
  ["media", "Media", "media"],
  ["audio", "Audio", "audio"],
  ["text", "Text", "text"],
  ["stickers", "Stickers", "sticker"],
  ["effects", "Effects", "effects"],
  ["transitions", "Transitions", "transitions"],
  ["captions", "Captions", "captions"],
  ["filters", "Filters", "filters"],
  ["adjustment", "Adjustment", "adjust"],
  ["templates", "Templates", "templates"],
];

const SUBS = {
  media: [["import", "Import"], ["favorites", "Favorites"], ["presets", "My presets"], ["library", "Library"]],
  audio: [["music", "Music"], ["sfx", "Sound effects"], ["mine", "My music"], ["extract", "Extract audio"], ["record", "Recordings"]],
  text: [["add", "Add text"], ["effects", "Effects"], ["presets", "Text template"], ["auto", "Auto captions"], ["import", "Local captions"], ["lyrics", "Auto lyrics"], ["tts", "Text to speech"]],
  stickers: [["emoji", "Stickers"], ["shapes", "Shapes"], ["animated", "Animated"], ["local", "Local"]],
  captions: [["import", "Add captions"], ["auto", "Auto captions"], ["templates", "Templates"], ["lyrics", "Auto lyrics"]],
  adjustment: [["custom", "Adjustment"], ["presets", "My presets"], ["lut", "LUT"]],
  templates: [["mine", "My templates"]],
};
const CATEGORY = { effects: "video", transitions: "transition", filters: "filter" };

export function MaterialPanel() {
  const tab = useEditor((s) => s.leftTab);
  const sub = useEditor((s) => s.leftSub);
  const setTab = (id) => useEditor.setState({ leftTab: id, leftSub: null });
  const subs = useMemo(() => SUBS[tab] || groups(tab), [tab]);
  const active = sub && subs.some(([id]) => id === sub) ? sub : (subs.find(([id]) => id !== "favorites") || subs[0])[0];

  return (
    <div className="pane mpane">
      <TabStrip className="mtabs" active={tab}>
        {TABS.map(([id, label, icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`mtab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>
            <Icon name={icon} />{label}
          </button>
        ))}
      </TabStrip>
      <div className="mbody">
        <div className="msub">
          {subs.map(([id, label]) => <button key={id} type="button" className={active === id ? "on" : ""} title={label} onClick={() => useEditor.setState({ leftSub: id })}>{label}</button>)}
        </div>
        <div className="mcontent" key={`${tab}:${active}`}>
          {tab === "media" && (active === "library" ? <LibraryTab /> : active === "presets" ? <MyPresetsTab /> : <MediaTab sub={active} />)}
          {tab === "audio" && <AudioTab sub={active} />}
          {tab === "text" && (active === "tts" ? <NewSpeech /> : <TextMaterial sub={active} />)}
          {tab === "captions" && <TextMaterial sub={active} tab="captions" />}
          {tab === "stickers" && <StickerTab sub={active} />}
          {CATEGORY[tab] && <EffectGrid category={CATEGORY[tab]} group={active} />}
          {tab === "adjustment" && <AdjustTab sub={active} />}
          {tab === "templates" && <TemplatesTab />}
        </div>
      </div>
    </div>
  );
}

function groups(tab) {
  const list = listEffects(CATEGORY[tab]).filter((e) => e.id !== "lut");
  return [["favorites", "Favorites"], ...[...new Set(list.map((e) => e.group || "All"))].map((g) => [g, g])];
}

function AudioTab({ sub }) {
  const project = useEditor((s) => s.project);
  const importMedia = useEditor((s) => s.importMedia);
  const addToTimeline = useEditor((s) => s.addToTimeline);
  const recorder = useEditor((s) => s.recorder);
  if (sub === "music") return <MusicBeds />;
  if (sub === "sfx") return <SoundEffects />;
  const materials = Object.values(project.materials);
  const list = (items) => items.map((m) => (
    <div key={m.id} className="msound" draggable onDragStart={(e) => dragData(e, { materialId: m.id })} onDoubleClick={() => addToTimeline(m.id)}>
      <span className="mcover"><Icon name={m.recorded ? "mic" : "audio"} size={16} /></span>
      <span className="mwords"><b>{m.name}</b><i>{clock(m.duration)}</i></span>
      <button type="button" className="madd" title="Add to track" onClick={() => addToTimeline(m.id)}><Icon name="plus" size={11} stroke={2.6} /></button>
    </div>
  ));
  if (sub === "record") {
    return (
      <>
        <div className="mtoolbar"><button type="button" className="pill" onClick={() => useEditor.setState({ recorder: !recorder })}><Icon name="mic" size={13} />Record</button></div>
        {list(materials.filter((m) => m.recorded))}
      </>
    );
  }
  if (sub === "extract") {
    const clips = project.tracks.flatMap((t) => t.segments).filter((s) => project.materials[s.materialId]?.kind === "video" && project.materials[s.materialId].hasAudio !== false && !s.audioDetached);
    return (
      <>
        <div className="section-h">Take the sound out of a video clip</div>
        {clips.map((s) => (
          <div key={s.id} className="msound" onClick={() => extractAudio(s.id)}>
            <span className="mcover"><Icon name="media" size={16} /></span>
            <span className="mwords"><b>{project.materials[s.materialId].name}</b><i>{clock(s.duration)}</i></span>
            <span className="madd"><Icon name="plus" size={11} stroke={2.6} /></span>
          </div>
        ))}
        {!clips.length && <div className="empty">Put a video with sound on the timeline first.</div>}
      </>
    );
  }
  return (
    <>
      <div className="mtoolbar"><button type="button" className="pill" onClick={() => importMedia()}><span className="plus"><Icon name="plus" size={9} stroke={3} /></span>Import</button></div>
      {list(materials.filter((m) => m.kind === "audio" && m.imported && !m.recorded))}
    </>
  );
}

const clock = (us) => `${String(Math.floor((us || 0) / 60e6)).padStart(2, "0")}:${String(Math.round((us || 0) / 1e6) % 60).padStart(2, "0")}`;

const EMOJI = {
  Smileys: "😀 😂 🤣 😍 😎 🤩 🥳 😭 😡 🤯 😱 🥺 😴 🤔 🙄 😬 🤗 😇 🤠 🥶",
  Gestures: "👍 👎 👏 🙌 🙏 💪 👀 👋 🤝 ✌️ 🤞 👉 👈 ☝️ 👇 🫶 ✊ 🤙 💅 🫡",
  Symbols: "❤️ 🔥 ⭐ ✨ 💯 ✅ ❌ ⚡ 💥 💫 🎉 🎊 💡 🔔 📌 🏆 💰 🎯 🚀 💎",
  Nature: "🌈 ☀️ 🌙 ⛅ 🌧️ ❄️ 🌊 🌸 🌹 🍀 🌴 🐶 🐱 🦋 🐝 🦄 🐙 🐧 🦊 🐻",
  Food: "🍕 🍔 🍟 🌮 🍣 🍩 🍪 🎂 🍦 🍓 🍉 🍎 🥑 🍿 ☕ 🧋 🍺 🥂 🍫 🍜",
};

function StickerTab({ sub }) {
  const addGenerated = useEditor((s) => s.addGenerated);
  if (sub === "shapes") return <ShapeStickers />;
  if (sub === "animated") return <AnimatedStickers />;
  if (sub === "local") return <LocalStickers />;
  return (
    <>
      {Object.entries(EMOJI).map(([group, list]) => (
        <div key={group}>
          <div className="section-h">{group}</div>
          <div className="mcards">
            {list.split(" ").map((emoji) => (
              <div key={emoji} className="mcard" draggable onDragStart={(e) => dragData(e, { generate: { kind: "sticker", fields: { name: emoji, emoji } } })} onClick={() => addGenerated("sticker", { name: emoji, emoji }, { duration: 3 * US })}>
                <div className="mart">{emoji}<span className="madd"><Icon name="plus" size={11} stroke={2.6} /></span></div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function AdjustTab({ sub }) {
  const s = useEditor();
  if (sub === "presets") return <AdjustPresets />;
  if (sub === "lut") {
    const onFile = async (file) => {
      const text = await file.text();
      s.addGenerated("filter", { name: file.name.replace(/\.(cube|3dl)$/i, ""), filterId: "lut", lut: text }, { duration: 3 * US });
    };
    return (
      <label className="import-drop" style={{ cursor: "pointer" }}>
        <Icon name="filters" size={22} />
        <span>Import a .cube or .3dl LUT</span>
        <input type="file" accept=".cube,.3dl" style={{ display: "none" }} onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} />
      </label>
    );
  }
  return (
    <div className="mcards">
      <div className="mcard" draggable onDragStart={(e) => dragData(e, { generate: { kind: "adjust", fields: { name: "Adjustment" } } })} onClick={() => s.addGenerated("adjust", { name: "Adjustment" }, { duration: 3 * US })}>
        <div className="mart plain"><Icon name="adjust" size={26} /><span className="madd"><Icon name="plus" size={11} stroke={2.6} /></span></div>
        <span className="mname">Custom adjustment</span>
      </div>
    </div>
  );
}

function SoundEffects() {
  const [busy, setBusy] = useState(null);
  const preview = async (fx) => {
    const { url } = await renderSoundEffect(fx.id);
    new Audio(url).play();
  };
  const add = async (fx) => {
    setBusy(fx.id);
    try {
      const { url, duration } = await renderSoundEffect(fx.id);
      // A file on disk keeps the project small; a plain browser keeps the data URL.
      const saved = bridge.audio?.save && (await bridge.audio.save({ bytes: new Uint8Array(await (await fetch(url)).arrayBuffer()), name: `sound-${fx.id}`, ext: "wav" }));
      const source = saved?.path ? { path: saved.path } : { url, path: url };
      const material = createMaterial("audio", { name: fx.name, ...source, duration, imported: true, addedAt: Date.now(), sfx: fx.id });
      const s = useEditor.getState(); // edits made while it rendered stay
      const project = ops.addMaterial(s.project, material);
      const r = ops.addClip(project, material.id, { at: s.time });
      s.commit(r.project, { label: "Add sound effect", select: [r.segmentId] });
    } catch (error) {
      useEditor.getState().showToast(`Could not add the sound: ${error.message}`);
    }
    setBusy(null);
  };
  const groups = [...new Set(SOUND_EFFECTS.map((f) => f.group))];
  return groups.map((g) => (
    <div key={g}>
      <div className="section-h">{g}</div>
      {SOUND_EFFECTS.filter((f) => f.group === g).map((fx) => (
        <div key={fx.id} className="msound" onClick={() => preview(fx)} title="Click to listen">
          <span className="mcover"><Icon name="play" size={12} /></span>
          <span className="mwords"><b>{fx.name}</b><i>{fx.duration.toFixed(1)} s</i></span>
          <button type="button" className="madd" title="Add to track" disabled={busy === fx.id} onClick={(e) => { e.stopPropagation(); add(fx); }}><Icon name="plus" size={11} stroke={2.6} /></button>
        </div>
      ))}
    </div>
  ));
}
