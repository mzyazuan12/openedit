// Panels for the local AI tools (captions, text to speech, background
// removal, noise reduction, voice recording, retouch). Each calls the main
// process through `bridge.ai`; the models run on this Mac.

import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { Icon } from "../components/Icon.jsx";
import { Group, SelectRow, SliderRow, Toggle } from "../components/Controls.jsx";
import { US, createMaterial, findSegment } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";

function useAi() {
  return bridge.ai || null;
}

function Busy({ state }) {
  if (!state) return null;
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ color: state.error ? "var(--danger)" : "var(--text-2)", marginBottom: 6 }}>{state.error || state.message}</div>
      {state.progress != null && !state.error && <div className="progress"><div style={{ width: `${Math.round(state.progress * 100)}%` }} /></div>}
    </div>
  );
}

export function AiActions({ mode, segment, material }) {
  const ai = useAi();
  if (mode === "retouch") return <RetouchTool segment={segment} />;
  if (!ai) return <div className="empty">AI tools run in the desktop app.</div>;
  if (mode === "captions") return <CaptionsTool ai={ai} />;
  if (mode === "lyrics") return <CaptionsTool ai={ai} lyrics />;
  if (mode === "record") return <RecordTool />;
  if (mode === "tts" || mode === "tts-new") return <TtsTool ai={ai} segment={segment} material={material} />;
  if (mode === "removebg") return <RemoveBgTool ai={ai} segment={segment} material={material} />;
  if (mode === "audio") return <AudioTools ai={ai} segment={segment} material={material} />;
  if (mode === "record") return <RecordTool />;
  if (mode === "retouch") return <RetouchTool segment={segment} />;
  if (mode === "clip") return <ClipTools ai={ai} segment={segment} material={material} />;
  return null;
}

function CaptionsTool({ ai, lyrics = false }) {
  const s = useEditor();
  const [language, setLanguage] = useState("auto");
  const [source, setSource] = useState("all");
  const [highlight, setHighlight] = useState(true);
  const [state, setState] = useState(null);
  const run = async () => {
    setState({ message: "Preparing audio…", progress: 0 });
    const off = ai.onProgress?.((p) => p.task === "captions" && setState({ message: p.message || "Transcribing…", progress: p.progress }));
    try {
      const segments = [];
      for (const track of s.project.tracks) {
        if (track.muted) continue;
        for (const seg of track.segments) {
          const m = s.project.materials[seg.materialId];
          if (!m || !(m.kind === "audio" || (m.kind === "video" && m.hasAudio !== false))) continue;
          if (source === "main" && !track.main) continue;
          segments.push({ path: m.path, start: seg.start, duration: seg.duration, sourceStart: seg.sourceStart, speed: seg.speed });
        }
      }
      if (!segments.length) throw new Error("There is no audio on the timeline to caption.");
      const result = await ai.captions({ segments, language: language === "auto" ? null : language, lyrics });
      let project = s.project;
      for (const cue of result.cues) {
        const mat = createMaterial("text", { name: cue.text.slice(0, 30), text: cue.text, caption: true, style: { size: 52, bold: true, stroke: { color: "#000000", width: 4 }, highlight: highlight ? "#ffe14d" : null } });
        project = ops.addMaterial(project, mat);
        const words = cue.words?.map((w) => ({ start: w.start - cue.start, end: w.end - cue.start, text: w.text }));
        project = ops.addClip(project, mat.id, { at: cue.start, duration: Math.max(200_000, cue.end - cue.start), fields: { words, transform: { x: 0, y: 0.72, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, flipH: false, flipV: false } } }).project;
      }
      s.commit(project, { label: "Auto captions" });
      setState({ message: `Added ${result.cues.length} captions (${result.language || language}).` });
    } catch (error) {
      setState({ error: error.message });
    } finally {
      off?.();
    }
  };
  return (
    <Group title={lyrics ? "Auto lyrics" : "Auto captions"}>
      <div style={{ color: "var(--text-2)", marginBottom: 10 }}>{lyrics ? "Recognises sung lyrics in the music on the timeline." : "Recognises speech on the timeline and adds timed captions."} Runs on this Mac with Whisper.</div>
      <SelectRow label="Language" value={language} onChange={setLanguage} options={[{ value: "auto", label: "Detect automatically" }, ...LANGS]} />
      <SelectRow label="Audio from" value={source} onChange={setSource} options={[{ value: "all", label: "All audio" }, { value: "main", label: "Main track only" }]} />
      <div className="row"><label>Highlight words</label><Toggle on={highlight} onChange={setHighlight} /><span /></div>
      <button className="btn primary" style={{ marginTop: 10, width: "100%" }} onClick={run}>Generate captions</button>
      <Busy state={state} />
    </Group>
  );
}

const LANGS = [["en", "English"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["it", "Italian"], ["pt", "Portuguese"], ["ja", "Japanese"], ["ko", "Korean"], ["zh", "Chinese"], ["ar", "Arabic"], ["hi", "Hindi"], ["ur", "Urdu"], ["ru", "Russian"], ["tr", "Turkish"], ["id", "Indonesian"], ["vi", "Vietnamese"], ["th", "Thai"], ["nl", "Dutch"], ["pl", "Polish"]].map(([value, label]) => ({ value, label }));

function TtsTool({ ai, segment, material }) {
  const s = useEditor();
  const [voices, setVoices] = useState([]);
  const [voice, setVoice] = useState("");
  const [text, setText] = useState(material?.kind === "text" ? material.text : "");
  const [speed, setSpeed] = useState(1);
  const [state, setState] = useState(null);
  useEffect(() => {
    ai.voices?.().then((list) => {
      setVoices(list || []);
      if (list?.length && !voice) setVoice(list[0].id);
    });
  }, []);
  const run = async () => {
    if (!text.trim()) return setState({ error: "Type some text first." });
    setState({ message: "Generating voice…", progress: null });
    try {
      const result = await ai.tts({ text, voice, speed });
      const audio = createMaterial("audio", { name: `Voice: ${text.slice(0, 24)}`, path: result.path, duration: result.duration, imported: true, addedAt: Date.now(), tts: { voice, text } });
      let project = ops.addMaterial(s.project, audio);
      const at = segment ? segment.start : s.time;
      project = ops.addClip(project, audio.id, { at }).project;
      s.commit(project, { label: "Text to speech" });
      setState({ message: "Voiceover added to the timeline." });
    } catch (error) {
      setState({ error: error.message });
    }
  };
  const groups = [...new Set(voices.map((v) => v.group || "Voices"))];
  return (
    <Group title="Text to speech">
      {!material && <textarea className="text-edit" placeholder="Type what the voice should say" value={text} onChange={(e) => setText(e.target.value)} />}
      {material && <div style={{ color: "var(--text-2)", marginBottom: 8 }}>Reads the selected text aloud.</div>}
      {groups.map((g) => (
        <div key={g}>
          <div className="section-h">{g}</div>
          <div className="chips">
            {voices.filter((v) => (v.group || "Voices") === g).map((v) => (
              <button key={v.id} className={`chip ${voice === v.id ? "on" : ""}`} onClick={() => setVoice(v.id)} title={v.language}>{v.name}</button>
            ))}
          </div>
        </div>
      ))}
      <SliderRow label="Speed" value={speed} min={0.5} max={2} step={0.05} onChange={setSpeed} suffix="x" />
      <button className="btn primary" style={{ marginTop: 10, width: "100%" }} onClick={run}><Icon name="voice" /> Generate</button>
      <Busy state={state} />
    </Group>
  );
}

function RemoveBgTool({ ai, segment, material }) {
  const s = useEditor();
  const [state, setState] = useState(null);
  const run = async () => {
    setState({ message: "Removing background…", progress: 0 });
    const off = ai.onProgress?.((p) => p.task === "removebg" && setState({ message: p.message || "Removing background…", progress: p.progress }));
    try {
      const result = await ai.removeBackground({ path: material.path, kind: material.kind, start: segment.sourceStart, duration: Math.round(segment.duration * (segment.speed || 1)) });
      const cut = createMaterial(material.kind === "image" ? "image" : "video", { ...material, id: undefined, name: `${material.name} (cutout)`, path: result.path, proxyPath: null, url: null, alpha: true, imported: true, addedAt: Date.now(), duration: result.duration ?? material.duration });
      delete cut.id;
      const withId = createMaterial(cut.kind, cut);
      let project = ops.addMaterial(s.project, withId);
      project = ops.updateSegment(project, segment.id, { materialId: withId.id, sourceStart: result.sourceStart ?? 0, removeBg: true });
      s.commit(project, { label: "Remove background" });
      setState({ message: "Background removed." });
    } catch (error) {
      setState({ error: error.message });
    } finally {
      off?.();
    }
  };
  return (
    <Group title="Auto removal">
      <div style={{ color: "var(--text-2)", marginBottom: 10 }}>Cuts the person out of the clip. Runs on this Mac.</div>
      <button className="btn primary" style={{ width: "100%" }} disabled={segment.removeBg} onClick={run}>{segment.removeBg ? "Background removed" : "Remove background"}</button>
      <Busy state={state} />
    </Group>
  );
}

function AudioTools({ ai, segment, material }) {
  const s = useEditor();
  const [state, setState] = useState(null);
  const process = async (task, label, options = {}) => {
    setState({ message: `${label}…`, progress: null });
    try {
      const result = await ai.processAudio({ task, path: material.path, start: segment.sourceStart, duration: Math.round(segment.duration * (segment.speed || 1)), ...options });
      const out = createMaterial("audio", { name: `${material.name} (${label.toLowerCase()})`, path: result.path, duration: result.duration, imported: true, addedAt: Date.now() });
      let project = ops.addMaterial(s.project, out);
      if (task === "denoise" || task === "normalize" || task === "enhance") {
        // Replace the clip's sound: mute the original, add the cleaned audio under it.
        project = ops.updateSegment(project, segment.id, { volume: 0 });
        project = ops.addClip(project, out.id, { at: segment.start, duration: segment.duration }).project;
      } else {
        project = ops.addClip(project, out.id, { at: segment.start, duration: Math.min(segment.duration, result.duration) }).project;
      }
      s.commit(project, { label });
      setState({ message: `${label}: done.` });
    } catch (error) {
      setState({ error: error.message });
    }
  };
  return (
    <>
      <Group title="Clean up">
        <div className="chips">
          <button className="chip" onClick={() => process("denoise", "Reduce noise")}>Reduce noise</button>
          <button className="chip" onClick={() => process("enhance", "Enhance voice")}>Enhance voice</button>
          <button className="chip" onClick={() => process("normalize", "Normalize loudness")}>Normalize</button>
        </div>
      </Group>
      <Group title="Separate">
        <div className="chips">
          <button className="chip" onClick={() => process("vocals", "Vocals only")}>Vocals only</button>
          <button className="chip" onClick={() => process("instrumental", "Remove vocals")}>Remove vocals</button>
        </div>
      </Group>
      <Group title="Beats">
        <button className="chip" onClick={async () => {
          setState({ message: "Finding beats…" });
          try {
            const result = await ai.beats({ path: material.path });
            const beats = result.beats.map((t) => t - segment.sourceStart).filter((t) => t >= 0 && t <= segment.duration * (segment.speed || 1)).map((t) => Math.round(t / (segment.speed || 1)));
            let project = ops.updateSegment(s.project, segment.id, { beats });
            for (const b of beats) project = ops.addMarker(project, segment.start + b, "", "#4dd2ff");
            s.commit(project, { label: "Beats" });
            setState({ message: `Marked ${beats.length} beats.` });
          } catch (error) {
            setState({ error: error.message });
          }
        }}>Mark beats</button>
      </Group>
      <Busy state={state} />
    </>
  );
}

function RecordTool() {
  const s = useEditor();
  const [recording, setRecording] = useState(null);
  const [state, setState] = useState(null);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
      const chunks = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        const saved = await bridge.ai.saveRecording(new Uint8Array(await blob.arrayBuffer()));
        const audio = createMaterial("audio", { name: "Voiceover", path: saved.path, duration: saved.duration, imported: true, addedAt: Date.now() });
        let project = ops.addMaterial(s.project, audio);
        project = ops.addClip(project, audio.id, { at: recording.at }).project;
        s.commit(project, { label: "Record voiceover" });
        setState({ message: "Recording added." });
      };
      recorder.start();
      setRecording({ recorder, at: s.time });
      s.set({}); // keep state
    } catch (error) {
      setState({ error: `Microphone: ${error.message}` });
    }
  };
  return (
    <Group title="Record voiceover">
      <div style={{ color: "var(--text-2)", marginBottom: 10 }}>Records from your microphone, starting at the playhead.</div>
      {!recording ? (
        <button className="btn primary" style={{ width: "100%" }} onClick={start}><Icon name="mic" /> Start recording</button>
      ) : (
        <button className="btn" style={{ width: "100%", background: "var(--danger)" }} onClick={() => { recording.recorder.stop(); setRecording(null); }}><Icon name="record" fill /> Stop</button>
      )}
      <Busy state={state} />
    </Group>
  );
}

function RetouchTool({ segment }) {
  const update = useEditor((s) => s.update);
  const r = segment.retouch || { smooth: 0, whiten: 0, sharpen: 0 };
  return (
    <Group title="Retouch">
      <SliderRow label="Smooth" value={r.smooth} min={0} max={100} onChange={(v) => update(segment.id, { retouch: { ...r, smooth: v } }, "rt-s")} />
      <SliderRow label="Whiten" value={r.whiten} min={0} max={100} onChange={(v) => update(segment.id, { retouch: { ...r, whiten: v } }, "rt-w")} />
      <SliderRow label="Sharpen" value={r.sharpen} min={0} max={100} onChange={(v) => update(segment.id, { retouch: { ...r, sharpen: v } }, "rt-sh")} />
    </Group>
  );
}

function ClipTools({ ai, segment, material }) {
  const s = useEditor();
  const [state, setState] = useState(null);
  return (
    <>
      {(material.kind === "video") && <AudioTools ai={ai} segment={segment} material={material} />}
      <Group title="Auto reframe">
        <div style={{ color: "var(--text-2)", marginBottom: 8 }}>Keeps the subject in frame when the canvas ratio changes.</div>
        <button className="chip" onClick={async () => {
          setState({ message: "Tracking the subject…" });
          try {
            const result = await ai.reframe({ path: material.path, start: segment.sourceStart, duration: Math.round(segment.duration * (segment.speed || 1)), canvas: s.project.canvas, width: material.width, height: material.height });
            const keyframes = { ...(segment.keyframes || {}), "transform.x": result.keys.map((k) => ({ t: Math.round(k.t / (segment.speed || 1)), v: k.x, ease: "easeInOut" })), "transform.y": result.keys.map((k) => ({ t: Math.round(k.t / (segment.speed || 1)), v: k.y, ease: "easeInOut" })) };
            s.update(segment.id, { keyframes, transform: { scale: result.scale } });
            setState({ message: "Reframed." });
          } catch (error) {
            setState({ error: error.message });
          }
        }}>Reframe to canvas</button>
      </Group>
      <Busy state={state} />
    </>
  );
}

export const _f = findSegment;
export const _u = US;
