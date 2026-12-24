// Audio inspector, "Basic": Volume and fades, Normalize loudness, Enhance
// voice, Reduce noise, Isolate voice, Separate audio, Fill channel, plus
// Ducking. Used by audio clips and by the Audio tab of video clips.

import { useState } from "react";
import { useEditor } from "../store.js";
import { writeValue, useLiveValue } from "../components/Controls.jsx";
import { US } from "../../engine/project.js";
import { setKey, hasKeyAt } from "../../engine/keyframes.js";
import { gainToDb, dbToGain, VOLUME_MIN_DB, VOLUME_MAX_DB } from "../../engine/audio/dsp.js";
import { FADE_SHAPES, fadeCurve } from "../../engine/audio/fades.js";
import { Section, Param, Keyframes, Combo, CheckRow } from "./controls.jsx";
import { useJobs, jobSummary } from "./jobs.js";
import { setAudioProcess, setEnhance, separateStems, resetSeparation, applyDucking, removeDucking, STEMS } from "./actions.js";

export const LOUDNESS_TARGETS = [
  { value: -23, label: "Default (-23 LUFS)" },
  { value: -14, label: "YouTube (-14 LUFS)" },
  { value: -12, label: "TikTok (-12 LUFS)" },
];

export function AudioBasicPanel({ segment, material }) {
  return (
    <div className="au-panel">
      <BasicGroup segment={segment} />
      <LoudnessGroup segment={segment} />
      <EnhanceGroup segment={segment} />
      <NoiseGroup segment={segment} />
      <IsolateGroup segment={segment} />
      <SeparateGroup segment={segment} />
      <FillChannelGroup segment={segment} material={material} />
      <DuckingGroup segment={segment} />
    </div>
  );
}

function FadeShape({ segment, field, fadeOut }) {
  const update = useEditor((s) => s.update);
  const shape = segment[field] || "linear";
  const curve = fadeCurve(shape);
  const points = Array.from({ length: 13 }, (_, i) => `${1 + i},${13 - 12 * curve(fadeOut ? 1 - i / 12 : i / 12)}`).join(" ");
  return (
    <Combo className="au-iconbtn au-right" title="Fade curve" value={shape} options={FADE_SHAPES.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => update(segment.id, { [field]: v })}>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.2"><polyline points={points} /></svg>
    </Combo>
  );
}

function BasicGroup({ segment }) {
  const update = useEditor((s) => s.update);
  const time = useEditor((s) => s.time);
  const gain = useLiveValue(segment, "volume") ?? 1;
  const db = Math.round(gainToDb(gain) * 10) / 10;
  const enabled = !segment.audioBasicOff;
  const local = Math.min(segment.duration, Math.max(0, time - segment.start));
  const fadeMax = Math.min(10, segment.duration / US);
  const reset = () => update(segment.id, { volume: 1, fadeIn: 0, fadeOut: 0, fadeInShape: "linear", fadeOutShape: "linear", ducking: null, keyframes: { ...(segment.keyframes || {}), volume: [] } });
  const addKey = () => {
    if (hasKeyAt(segment.keyframes, "volume", local)) return;
    update(segment.id, { keyframes: setKey(segment.keyframes, "volume", local, gain) });
  };
  const setFade = (field, seconds) => update(segment.id, { [field]: Math.round(seconds * US) }, field);
  const column = (field, fadeOut) => <span className="au-kf"><FadeShape segment={segment} field={field} fadeOut={fadeOut} /></span>;
  return (
    <Section title="Basic" defaultOpen checked={enabled} onCheck={(on) => update(segment.id, { audioBasicOff: !on })} onReset={reset}
      keyframe={<button type="button" className="au-iconbtn" title="Add keyframe" disabled={!enabled} onClick={addKey}><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M6 1.2L10.8 6 6 10.8 1.2 6z" /></svg></button>}>
      <Param label="Volume" value={db} min={VOLUME_MIN_DB} max={VOLUME_MAX_DB} step={0.1} decimals={1} unit="dB" center={0} defaultValue={0} disabled={!enabled}
        format={(v) => (v <= VOLUME_MIN_DB ? "-∞dB" : `${Number(v).toFixed(1)}dB`)}
        onChange={(v) => writeValue(segment.id, "volume", dbToGain(v))}
        keyframe={<Keyframes segment={segment} path="volume" value={gain} />} />
      <Param label="Fade in" value={(segment.fadeIn || 0) / US} min={0} max={fadeMax} step={0.1} decimals={1} unit="s" defaultValue={0} disabled={!enabled} onChange={(v) => setFade("fadeIn", v)} keyframe={column("fadeInShape", false)} />
      <Param label="Fade out" value={(segment.fadeOut || 0) / US} min={0} max={fadeMax} step={0.1} decimals={1} unit="s" defaultValue={0} disabled={!enabled} onChange={(v) => setFade("fadeOut", v)} keyframe={column("fadeOutShape", true)} />
    </Section>
  );
}

function LoudnessGroup({ segment }) {
  const update = useEditor((s) => s.update);
  const on = Boolean(segment.normalize);
  const target = segment.normalize === true ? -14 : on ? segment.normalize : -23;
  const set = (value) => {
    update(segment.id, { normalize: value });
    if (value !== false) useEditor.getState().showToast(`Normalized loudness to ${value} LUFS`);
  };
  return (
    <Section title="Normalize loudness" collapsible={false} checked={on} onCheck={(v) => set(v ? -23 : false)}>
      {on ? (
        <div className="au-row">
          <span className="au-rowlabel">Target loudness</span>
          <Combo value={target} options={LOUDNESS_TARGETS} onChange={set} />
        </div>
      ) : null}
    </Section>
  );
}

function EnhanceGroup({ segment }) {
  const update = useEditor((s) => s.update);
  const job = useJobs((s) => s.jobs[`${segment.id}:enhance`]);
  const on = Boolean(segment.enhanceVoice);
  const intensity = segment.enhanceVoice?.intensity ?? 50;
  const set = (v) => update(segment.id, { enhanceVoice: { intensity: v } }, "enhance");
  return (
    <Section title="Enhance voice" checked={on} onCheck={(v) => setEnhance(segment.id, v)} checkDisabled={Boolean(job && !job.error)} summary={jobSummary(job)} error={job?.error}
      help="Removes background noise, cuts rumble and muddiness, lifts presence and evens out the level so speech is clearer." onReset={() => on && set(50)} resetDisabled={!on}>
      <Param label="Intensity" value={intensity} min={0} max={100} step={25} ticks={[0, 25, 50, 75, 100]} defaultValue={50} disabled={!on} onChange={set} />
    </Section>
  );
}

function NoiseGroup({ segment }) {
  const job = useJobs((s) => s.jobs[`${segment.id}:denoise`]);
  return (
    <Section title="Reduce noise" collapsible={false} checked={Boolean(segment.audioProcess?.denoise) || Boolean(job && !job.error)}
      checkDisabled={Boolean(job && !job.error)} summary={jobSummary(job)} error={job?.error} onCheck={(on) => setAudioProcess(segment.id, { denoise: on })} />
  );
}

function IsolateGroup({ segment }) {
  const job = useJobs((s) => s.jobs[`${segment.id}:isolate`]);
  const isolate = segment.audioProcess?.isolate || null;
  return (
    <Section title="Isolate voice" checked={Boolean(isolate)} checkDisabled={Boolean(job && !job.error)} summary={jobSummary(job)} error={job?.error}
      onCheck={(on) => setAudioProcess(segment.id, { isolate: on ? "instrumental" : null })}>
      <div className="au-row">
        <Combo value={isolate || "instrumental"} options={[{ value: "instrumental", label: "Remove vocal" }, { value: "vocals", label: "Keep vocal" }]}
          disabled={Boolean(job && !job.error)} onChange={(v) => setAudioProcess(segment.id, { isolate: v })} />
      </div>
    </Section>
  );
}

function SeparateGroup({ segment }) {
  const job = useJobs((s) => s.jobs[`${segment.id}:separate`]);
  const [picked, setPicked] = useState(["vocals"]);
  const [keep, setKeep] = useState(true);
  const done = Boolean(segment.separated);
  const busy = Boolean(job && !job.error);
  const toggle = (id) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  return (
    <Section title="Separate audio" checked={done} checkDisabled={busy} summary={jobSummary(job)} error={job?.error}
      onCheck={(on) => (on ? separateStems(segment.id, picked, keep) : resetSeparation(segment.id))}
      onReset={() => resetSeparation(segment.id)} resetDisabled={!done}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px 8px" }}>
        {STEMS.map(([id, label]) => (
          <button type="button" key={id} disabled={done || busy} onClick={() => toggle(id)}
            style={{ height: 30, borderRadius: 6, background: "rgba(255,255,255,0.05)", border: `1px solid ${picked.includes(id) ? "var(--accent)" : "transparent"}` }}>{label}</button>
        ))}
      </div>
      <div className="au-row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
        <CheckRow on={keep} onChange={setKeep} label="Keep remaining audio" disabled={done || busy} />
        <button type="button" className="au-btn" style={{ minWidth: 78, height: 22 }} disabled={done || busy || !picked.length} onClick={() => separateStems(segment.id, picked, keep)}>Apply</button>
      </div>
    </Section>
  );
}

const FILL = [
  { value: "left", label: "Left channel to both" },
  { value: "right", label: "Right channel to both" },
  { value: "mono", label: "Mix both to mono" },
];

function FillChannelGroup({ segment, material }) {
  const update = useEditor((s) => s.update);
  const mono = material?.channels === 1;
  const value = segment.channelFill || null;
  return (
    <Section title="Fill channel" help={mono ? "Mono material does not require channel configuration" : "Fill one channel with the audio from the other channel."}
      checked={Boolean(value)} checkDisabled={mono} onCheck={(on) => update(segment.id, { channelFill: on ? "left" : null })}
      onReset={() => update(segment.id, { channelFill: null })} resetDisabled={!value}>
      <div className="au-row">
        <Combo value={value || "left"} options={FILL} disabled={mono} onChange={(v) => update(segment.id, { channelFill: v })} />
      </div>
    </Section>
  );
}

function DuckingGroup({ segment }) {
  const job = useJobs((s) => s.jobs[`${segment.id}:duck`]);
  const [amount, setAmount] = useState(segment.ducking?.amountDb ?? -12);
  const on = Boolean(segment.ducking);
  const busy = Boolean(job && !job.error);
  return (
    <Section title="Ducking" help="Lowers this clip while other clips are speaking." checked={on} checkDisabled={busy}
      summary={jobSummary(job)} error={job?.error} onCheck={(v) => (v ? applyDucking(segment.id, amount) : removeDucking(segment.id))}>
      <Param label="Reduce by" value={amount} min={-40} max={0} step={1} unit="dB" defaultValue={-12} onChange={setAmount} />
      <div className="au-row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="au-btn" style={{ minWidth: 78, height: 22 }} disabled={busy} onClick={() => applyDucking(segment.id, amount)}>Apply</button>
      </div>
    </Section>
  );
}
