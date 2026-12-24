// The "Text-to-speech" tab.

import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import * as ops from "../../engine/ops.js";
import { commit } from "./actions.js";
import { Checkbox, Segmented, SliderBlock } from "./controls.jsx";
import { generateSpeech, speechFor } from "./speech.js";

export function TtsTab({ segment, material }) {
  const project = useEditor((s) => s.project);
  const [voices, setVoices] = useState([]);
  const [query, setQuery] = useState("");
  const existing = speechFor(project, segment.id);
  const [voice, setVoice] = useState(existing?.material.tts.voice || "");
  const [speed, setSpeed] = useState(existing?.material.tts.speed || 1);
  const [all, setAll] = useState(false);
  const [status, setStatus] = useState(null);
  const ai = bridge.ai;

  useEffect(() => {
    let alive = true;
    ai?.voices?.().then((list) => {
      if (!alive) return;
      setVoices(list || []);
      setVoice((v) => v || list?.[0]?.id || "");
    }).catch((error) => alive && setStatus({ error: error.message }));
    return () => (alive = false);
  }, []);

  if (!ai) return <div className="txt-empty">Text-to-speech runs in the desktop app.</div>;

  const run = async () => {
    setStatus({ message: "Generating speech..." });
    try {
      const made = await generateSpeech(segment.id, { voice, speed, all: all && material.caption, onProgress: (i, n) => n > 1 && setStatus({ message: `Generating speech... ${i + 1}/${n}` }) });
      setStatus(made ? null : { error: "Type some text first." });
    } catch (error) {
      setStatus({ error: error.message });
    }
  };
  const q = query.toLowerCase();
  const shown = voices.filter((v) => !q || `${v.name} ${v.language} ${v.group || ""}`.toLowerCase().includes(q));
  const busy = status && !status.error;
  return (
    <div className="txt-tab">
      <Segmented items={[{ id: "tts", label: "Text-to-speech" }]} value="tts" onChange={() => {}} />
      <div className="txt-search"><input placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></div>
      <div className="txt-rule" />
      <div className="txt-scroll">
        <div className="txt-voices">
          {shown.map((v) => (
            <button key={v.id} type="button" className={voice === v.id ? "on" : ""} onClick={() => setVoice(v.id)} title={`${v.name} (${v.language})`}>
              <i>{v.name.slice(0, 1)}</i>
              <span><b>{v.name}</b><small>{[v.language, v.gender].filter(Boolean).join(" · ")}</small></span>
            </button>
          ))}
          {!shown.length && <div className="txt-empty">{voices.length ? "No content" : "Loading voices..."}</div>}
        </div>
      </div>
      <div className="txt-params">
        <SliderBlock label="Speed" min={0.5} max={2} step={0.1} suffix="x" value={speed} onChange={setSpeed} />
        {material.caption && <Checkbox checked={all} onChange={setAll} label="Apply to all" />}
        {status && <div className={status.error ? "txt-error" : "txt-note"}>{status.error || status.message}</div>}
      </div>
      <div className="txt-bottom left">
        <Checkbox checked={Boolean(material.ttsAuto)} label="Update speech according to script" onChange={(on) => commit(ops.updateMaterial(useEditor.getState().project, material.id, { ttsAuto: on }), "Text to speech")} />
        <button type="button" className="txt-btn primary" style={{ marginLeft: "auto" }} disabled={!voice || busy} onClick={run}>Generate speech</button>
      </div>
    </div>
  );
}
