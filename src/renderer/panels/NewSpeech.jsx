// "Text to speech" in the media panel: type a script, pick a voice, and get a
// voiceover clip at the playhead. The voices run on this computer.

import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { Icon } from "../components/Icon.jsx";
import { Group, SliderRow } from "../components/Controls.jsx";
import { createMaterial } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";

function Busy({ state }) {
  if (!state) return null;
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ color: state.error ? "var(--danger)" : "var(--text-2)", marginBottom: 6 }}>{state.error || state.message}</div>
      {state.progress != null && !state.error && <div className="progress"><div style={{ width: `${Math.round(state.progress * 100)}%` }} /></div>}
    </div>
  );
}

export function NewSpeech() {
  const ai = bridge.ai;
  const s = useEditor();
  const [voices, setVoices] = useState([]);
  const [voice, setVoice] = useState("");
  const [text, setText] = useState("");
  const [speed, setSpeed] = useState(1);
  const [state, setState] = useState(null);
  useEffect(() => {
    ai?.voices().then((list) => {
      setVoices(list || []);
      if (list?.length && !voice) setVoice(list[0].id);
    });
  }, []);
  if (!ai) return <div className="empty">Text to speech runs in the desktop app.</div>;
  const run = async () => {
    if (!text.trim()) return setState({ error: "Type some text first." });
    setState({ message: "Generating voice…", progress: null });
    try {
      const result = await ai.tts({ text, voice, speed });
      const audio = createMaterial("audio", { name: `Voice: ${text.slice(0, 24)}`, path: result.path, duration: result.duration, imported: true, addedAt: Date.now(), tts: { voice, text } });
      let project = ops.addMaterial(s.project, audio);
      project = ops.addClip(project, audio.id, { at: s.time }).project;
      s.commit(project, { label: "Text to speech" });
      setState({ message: "Voiceover added to the timeline." });
    } catch (error) {
      setState({ error: error.message });
    }
  };
  const groups = [...new Set(voices.map((v) => v.group || "Voices"))];
  return (
    <Group title="Text to speech">
      <textarea className="text-edit" placeholder="Type what the voice should say" value={text} onChange={(e) => setText(e.target.value)} />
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
