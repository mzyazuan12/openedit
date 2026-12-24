// Built-in music: procedural loops synthesised on this machine (Material
// panel, Audio > Music).

import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import * as ops from "../../engine/ops.js";
import { createMaterial } from "../../engine/project.js";
import { MUSIC_BEDS, synthesizeBed, bedDuration } from "../../engine/audio/music.js";
import { encodeWav, toDataUrl } from "../../engine/audio/wav.js";
import "./audio.css";

const rendered = new Map(); // id → { bytes, url, duration, path }

function render(id) {
  if (!rendered.has(id)) {
    const { channels, sampleRate, duration } = synthesizeBed(id);
    const bytes = encodeWav(channels, sampleRate);
    rendered.set(id, { bytes, url: toDataUrl(bytes), duration, path: null });
  }
  return rendered.get(id);
}

// Synthesis takes a moment; let the spinner paint first.
const later = (fn) => new Promise((resolve) => setTimeout(() => resolve(fn()), 30));
const minutes = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function MusicBeds() {
  const [search, setSearch] = useState("");
  const [playing, setPlaying] = useState(null);
  const [busy, setBusy] = useState(null);
  const audio = useRef(null);
  useEffect(() => () => audio.current?.pause(), []);

  const preview = async (bed) => {
    audio.current?.pause();
    if (playing === bed.id) return setPlaying(null);
    setBusy(bed.id);
    const { url } = await later(() => render(bed.id));
    setBusy(null);
    audio.current = new Audio(url);
    audio.current.loop = true;
    audio.current.play().catch(() => {});
    setPlaying(bed.id);
  };

  const add = async (bed) => {
    setBusy(bed.id);
    try {
      const data = await later(() => render(bed.id));
      // A file on disk keeps the project small; the data URL is the fallback.
      if (!data.path && bridge.audio?.save) data.path = (await bridge.audio.save({ bytes: data.bytes, name: `music-${bed.id}`, ext: "wav" })).path;
      const s = useEditor.getState();
      const material = createMaterial("audio", { name: bed.name, url: data.path ? undefined : data.url, path: data.path || data.url, duration: data.duration, music: bed.id, imported: true, addedAt: Date.now() });
      const project = ops.addMaterial(s.project, material);
      const result = ops.addClip(project, material.id, { at: s.time });
      s.commit(result.project, { label: "Add music", select: [result.segmentId] });
      s.loadMediaInfo(material);
    } catch (error) {
      useEditor.getState().showToast(`Could not add the music: ${error.message}`);
    }
    setBusy(null);
  };

  const list = MUSIC_BEDS.filter((b) => `${b.name} ${b.mood}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="au-list">
      <input className="au-search" placeholder="Search songs" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      {list.map((bed, i) => (
        <div key={bed.id} className={`au-track-row ${playing === bed.id ? "on" : ""}`} onClick={() => preview(bed)}>
          <div className="au-cover" style={{ background: `linear-gradient(135deg, hsl(${(i * 53 + 250) % 360} 55% 48%), hsl(${(i * 53 + 300) % 360} 55% 28%))` }}>
            <span>
              <svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor">{playing === bed.id ? <path d="M1 1h2v6H1zM5 1h2v6H5z" /> : <path d="M1.5 0.5l6 3.5-6 3.5z" />}</svg>
            </span>
          </div>
          <div className="au-track-text">
            <b>{bed.name}</b>
            <small>{busy === bed.id ? "Preparing..." : `${bed.mood} · ${minutes(bedDuration(bed))}`}</small>
          </div>
          <button type="button" className="au-add" title="Add to track" disabled={busy === bed.id} onClick={(e) => { e.stopPropagation(); add(bed); }}>+</button>
        </div>
      ))}
      {!list.length && <div className="au-hint">No music matches.</div>}
    </div>
  );
}
