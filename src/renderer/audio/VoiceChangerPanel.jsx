// "Voice changer": voice filters and voice characters, their parameters and
// the clip's pitch. All of it is real-time DSP, identical in export.

import { useState } from "react";
import { useEditor } from "../store.js";
import { hub } from "../hub.js";
import { writeValue } from "../components/Controls.jsx";
import { setKey, animatedValue } from "../../engine/keyframes.js";
import { VOICE_PRESETS, VOICE_CATEGORIES, getVoicePreset, voiceParams } from "../../engine/audio/voice-presets.js";
import { Param, Keyframes, Segmented, CheckRow } from "./controls.jsx";
import { applyVoiceToAll } from "./actions.js";
import "./audio.css";

function VoiceGlyph({ id }) {
  // A small waveform whose shape differs per voice.
  let seed = 0;
  for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) % 9973;
  const bars = Array.from({ length: 7 }, (_, i) => 4 + ((seed >> (i % 5)) + i * 7) % 18);
  return (
    <svg width="28" height="24" viewBox="0 0 28 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {bars.map((h, i) => <path key={i} d={`M${2 + i * 4} ${12 - h / 2}v${h}`} />)}
    </svg>
  );
}

const clearedParamKeys = (segment) => {
  const map = { ...(segment.keyframes || {}) };
  for (const key of Object.keys(map)) if (key.startsWith("voiceEffect.")) map[key] = [];
  return map;
};

export function VoiceChangerPanel({ segment }) {
  const time = useEditor((s) => s.time);
  const update = useEditor((s) => s.update);
  const current = segment.voiceEffect?.id || null;
  const [category, setCategory] = useState(getVoicePreset(current)?.category || "filter");
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(false);
  const [autoPlay, setAutoPlay] = useState(true);
  const preset = getVoicePreset(current);
  const local = Math.min(segment.duration, Math.max(0, time - segment.start));
  const values = voiceParams(segment.voiceEffect);
  const list = VOICE_PRESETS.filter((v) => (search ? v.name.toLowerCase().includes(search.toLowerCase()) : v.category === category));

  const choose = (id) => {
    update(segment.id, { voiceEffect: id ? { id, params: {}, amount: null } : null, keyframes: clearedParamKeys(segment) });
    if (all) applyVoiceToAll(segment.id);
    if (autoPlay && id && hub.player) {
      hub.player.seek(segment.start);
      hub.player.play();
    }
  };

  const setParam = (key, value) => {
    const path = `voiceEffect.params.${key}`;
    if (segment.keyframes?.[path]?.length) {
      update(segment.id, { keyframes: setKey(segment.keyframes, path, local, value) }, `kf:${path}`);
    } else {
      update(segment.id, { voiceEffect: { ...segment.voiceEffect, params: { ...values, [key]: value } } }, path);
      if (all) applyVoiceToAll(segment.id);
    }
  };

  const reset = () => {
    update(segment.id, { voiceEffect: null, pitch: 0, keyframes: { ...clearedParamKeys(segment), pitch: [] } });
    if (all) applyVoiceToAll(segment.id);
  };

  const pitch = animatedValue(segment, "pitch", local) || 0;

  return (
    <div className="au-panel au-voices">
      <Segmented value={category} options={VOICE_CATEGORIES} onChange={(v) => { setCategory(v); setSearch(""); }} />
      <CheckRow on={all} label="Apply to all" onChange={(v) => { setAll(v); if (v) applyVoiceToAll(segment.id); }} />
      <input className="au-search" placeholder="Search voices" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      <div className="au-rule" />
      <div className="au-grid">
        <button type="button" className={`au-tile ${!current ? "on" : ""}`} onClick={() => choose(null)}>
          <span className="au-tile-art"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="11" cy="11" r="8" /><path d="M5.5 5.5l11 11" /></svg></span>
          <span className="au-tile-name">None</span>
        </button>
        {list.map((v) => (
          <button type="button" key={v.id} className={`au-tile ${current === v.id ? "on" : ""}`} title={v.name} onClick={() => choose(v.id)}>
            <span className="au-tile-art"><VoiceGlyph id={v.id} /></span>
            <span className="au-tile-name">{v.name}</span>
          </button>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {preset?.params.map((p) => {
          const path = `voiceEffect.params.${p.key}`;
          const value = animatedValue(segment, path, local) ?? values[p.key];
          return <Param key={`${preset.id}.${p.key}`} label={p.label} value={value} min={p.min} max={p.max} step={1} defaultValue={p.default} onChange={(v) => setParam(p.key, v)} keyframe={<Keyframes segment={segment} path={path} value={value} />} />;
        })}
        <Param label="Pitch" value={pitch} min={-12} max={12} step={1} center={0} defaultValue={0} unit="st" onChange={(v) => writeValue(segment.id, "pitch", v)} keyframe={<Keyframes segment={segment} path="pitch" value={pitch} />} />
      </div>
      <div className="au-bottombar">
        <CheckRow on={autoPlay} onChange={setAutoPlay} label="Auto-play after loading" />
        <button type="button" className="au-btn" style={{ height: 22 }} onClick={reset}>Redo</button>
      </div>
    </div>
  );
}
