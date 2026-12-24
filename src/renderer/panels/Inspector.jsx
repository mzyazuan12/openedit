import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { Icon } from "../components/Icon.jsx";
import { PropSlider, SliderRow, Group, Toggle, ColorInput, SelectRow, writeValue, useLiveValue, KeyframeButton } from "../components/Controls.jsx";
import { findSegment, US, RATIOS, DEFAULT_ADJUST, formatTimecode } from "../../engine/project.js";
import { DEFAULT_TEXT_STYLE } from "../../engine/text.js";
import { listEffects, listAnimations } from "../registry.js";
import * as ops from "../../engine/ops.js";
import { bridge } from "../bridge.js";
import { AiActions } from "./AiActions.jsx";

const SPEED_CURVES = {
  Montage: [{ t: 0, v: 1 }, { t: 0.3, v: 4 }, { t: 0.5, v: 0.6 }, { t: 0.7, v: 4 }, { t: 1, v: 1 }],
  Hero: [{ t: 0, v: 2 }, { t: 0.4, v: 2 }, { t: 0.5, v: 0.3 }, { t: 0.6, v: 2 }, { t: 1, v: 2 }],
  Bullet: [{ t: 0, v: 3 }, { t: 0.35, v: 0.25 }, { t: 0.65, v: 0.25 }, { t: 1, v: 3 }],
  "Jump cut": [{ t: 0, v: 1 }, { t: 0.45, v: 1 }, { t: 0.5, v: 8 }, { t: 0.55, v: 1 }, { t: 1, v: 1 }],
  "Flash in": [{ t: 0, v: 6 }, { t: 0.4, v: 1 }, { t: 1, v: 1 }],
  "Flash out": [{ t: 0, v: 1 }, { t: 0.6, v: 1 }, { t: 1, v: 6 }],
};

export function Inspector() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const tab = useEditor((s) => s.inspectorTab);
  const found = selection.length === 1 ? findSegment(project, selection[0]) : null;

  if (selection.length > 1) return <Pane title={`${selection.length} clips selected`}><MultiSelect /></Pane>;
  if (!found) return <ProjectDetails />;
  const { segment, track } = found;
  const material = project.materials[segment.materialId] || { kind: track.kind };
  const kind = material.kind === "image" ? "video" : material.kind;

  if (tab === "transition" && segment.transition !== undefined && track.main) return <Pane title="Transition"><TransitionPanel segment={segment} /></Pane>;

  const tabs = {
    video: [["video", "Video"], ...(material.hasAudio !== false && material.kind === "video" ? [["audio", "Audio"]] : []), ["speed", "Speed"], ["animation", "Animation"], ["adjust", "Adjust"], ["ai", "AI tools"]],
    audio: [["audio", "Basic"], ["speed", "Speed"], ["voice", "Voice effects"], ["ai", "AI tools"]],
    text: [["text", "Basic"], ["animation", "Animation"], ["tts", "Text-to-speech"]],
    sticker: [["sticker", "Basic"], ["animation", "Animation"]],
    effect: [["effect", "Effect"]],
    filter: [["filter", "Filter"]],
    adjust: [["adjust", "Adjust"]],
  }[kind] || [["video", "Clip"]];
  const active = tabs.find(([id]) => id === tab)?.[0] || tabs[0][0];

  return (
    <div className="pane">
      <div className="itabs">
        {tabs.map(([id, label]) => (
          <button key={id} className={`itab ${active === id ? "on" : ""}`} onClick={() => useEditor.setState({ inspectorTab: id })}>{label}</button>
        ))}
      </div>
      <div className="ibody">
        {active === "video" && <VideoPanel segment={segment} material={material} track={track} />}
        {active === "audio" && <AudioPanel segment={segment} material={material} />}
        {active === "voice" && <VoicePanel segment={segment} />}
        {active === "speed" && <SpeedPanel segment={segment} material={material} />}
        {active === "animation" && <AnimationPanel segment={segment} loopLabel={kind === "text" || kind === "sticker"} />}
        {active === "adjust" && <AdjustPanel segment={segment} />}
        {active === "text" && <TextPanel segment={segment} material={material} />}
        {active === "tts" && <AiActions segment={segment} material={material} mode="tts" />}
        {active === "sticker" && <TransformGroup segment={segment} />}
        {active === "effect" && <EffectPanel segment={segment} material={material} />}
        {active === "filter" && <FilterTrackPanel segment={segment} material={material} />}
        {active === "ai" && <AiActions segment={segment} material={material} mode="clip" />}
      </div>
    </div>
  );
}

function Pane({ title, children }) {
  return (
    <div className="pane">
      <div className="pane-title">{title}</div>
      <div className="ibody">{children}</div>
    </div>
  );
}

// Nothing selected: the project's details, with Modify for its settings.
function ProjectDetails() {
  const project = useEditor((s) => s.project);
  const [paths, setPaths] = useState(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    bridge.app?.paths?.().then(setPaths).catch(() => {});
  }, []);
  const ratioLabel = project.canvas.ratio === "original" ? "Original" : project.canvas.ratio;
  const proxies = Object.values(project.materials).some((m) => m.proxyPath);
  return (
    <div className="pane">
      <div className="itabs"><span className="itab on" style={{ display: "flex", alignItems: "center" }}>Details</span></div>
      <div className="details">
        <div className="kv"><span className="k">Name:</span><span className="v">{project.name}</span></div>
        <div className="kv"><span className="k">Saved:</span><span className="v">{paths?.projects ? `${paths.projects}/${project.id}` : "This device"}</span></div>
        <div className="kv"><span className="k">Import material:</span><span className="v">Keep in original place</span></div>
        <div className="kv"><span className="k">Proxy:</span><span className="v">{proxies ? "Turned on" : "Turned off"}</span></div>
        <hr />
        <div className="kv"><span className="k">Ratio:</span><span className="v">{ratioLabel}</span></div>
        <div className="kv"><span className="k">Resolution:</span><span className="v">{project.canvas.width} × {project.canvas.height}</span></div>
        <div className="kv"><span className="k">Frame rate:</span><span className="v">{Number(project.fps).toFixed(2)}fps</span></div>
      </div>
      <div className="pane-foot"><button className="btn-s" onClick={() => setEditing(true)}>Modify</button></div>
      {editing && <ProjectSettings onClose={() => setEditing(false)} />}
    </div>
  );
}

function ProjectSettings({ onClose }) {
  const project = useEditor((s) => s.project);
  const commit = useEditor((s) => s.commit);
  const [name, setName] = useState(project.name);
  const [ratio, setRatio] = useState(project.canvas.ratio in RATIOS ? project.canvas.ratio : "16:9");
  const [fps, setFps] = useState(String(project.fps));
  const [scale, setScale] = useState(1080);
  const bg = project.canvas.background || { type: "color", color: "#000000" };
  const save = () => {
    const [w, h] = RATIOS[ratio];
    const k = scale / Math.min(w, h);
    const even = (v) => Math.round((v * k) / 2) * 2;
    let next = ops.setCanvas(project, { ratio, width: even(w), height: even(h) });
    next = { ...next, name: name.trim() || project.name, fps: Number(fps) };
    commit(next, { label: "Project settings" });
    onClose();
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">Project settings<button className="iconbtn" onClick={onClose}><Icon name="close" /></button></div>
        <div className="modal-b">
          <div className="field"><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label>Ratio</label><select value={ratio} onChange={(e) => setRatio(e.target.value)}>{Object.keys(RATIOS).map((r) => <option key={r}>{r}</option>)}</select></div>
          <div className="field"><label>Resolution</label><select value={scale} onChange={(e) => setScale(Number(e.target.value))}>{[480, 720, 1080, 1440, 2160].map((v) => <option key={v} value={v}>{v === 2160 ? "4K" : v === 1440 ? "2K" : `${v}P`}</option>)}</select></div>
          <div className="field"><label>Frame rate</label><select value={fps} onChange={(e) => setFps(e.target.value)}>{["23.976", "24", "25", "29.97", "30", "50", "59.94", "60"].map((v) => <option key={v} value={v}>{v} fps</option>)}</select></div>
          <BackgroundGroup value={bg} onChange={(background) => commit(ops.setCanvas(useEditor.getState().project, { background }))} title="Canvas background" />
        </div>
        <div className="modal-f"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></div>
      </div>
    </div>
  );
}

function BackgroundGroup({ value, onChange, title = "Background" }) {
  const v = value || { type: "none" };
  return (
    <Group title={title}>
      <div className="chips" style={{ marginBottom: 8 }}>
        {[["none", "None"], ["color", "Color"], ["blur", "Blur"]].map(([id, label]) => (
          <button key={id} className={`chip ${(v.type || "none") === id ? "on" : ""}`} onClick={() => onChange(id === "none" ? null : { ...v, type: id, color: v.color || "#000000", blur: v.blur ?? 50 })}>{label}</button>
        ))}
      </div>
      {v.type === "color" && (
        <div className="chips">
          {["#000000", "#ffffff", "#1e1e1e", "#e94560", "#f5a623", "#f8e71c", "#7ed321", "#4a90e2", "#7c6cff", "#bd10e0"].map((c) => (
            <button key={c} className={`swatch ${v.color === c ? "on" : ""}`} style={{ background: c, outline: v.color === c ? "2px solid var(--accent)" : "none" }} onClick={() => onChange({ ...v, color: c })} />
          ))}
          <ColorInput value={v.color} onChange={(color) => onChange({ ...v, color })} />
        </div>
      )}
      {v.type === "blur" && (
        <div className="chips">
          {[25, 50, 75, 100].map((b, i) => <button key={b} className={`chip ${v.blur === b ? "on" : ""}`} onClick={() => onChange({ ...v, blur: b })}>Level {i + 1}</button>)}
        </div>
      )}
    </Group>
  );
}

function TransformGroup({ segment }) {
  const t = segment.transform || {};
  return (
    <Group title="Transform" right={<button className="btn ghost" style={{ height: 22 }} onClick={() => writeValue(segment.id, "transform", { x: 0, y: 0, scale: 1, rotation: 0 })}>Reset</button>}>
      <PropSlider segment={segment} path="transform.scale" label="Scale" min={1} max={500} scale={100} suffix="%" />
      <PropSlider segment={segment} path="transform.x" label="Position X" min={-200} max={200} scale={100} />
      <PropSlider segment={segment} path="transform.y" label="Position Y" min={-200} max={200} scale={100} />
      <PropSlider segment={segment} path="transform.rotation" label="Rotate" min={-360} max={360} suffix="°" />
      <div className="row">
        <label>Flip</label>
        <div className="chips">
          <button className={`chip ${t.flipH ? "on" : ""}`} onClick={() => writeValue(segment.id, "transform.flipH", !t.flipH)}>Horizontal</button>
          <button className={`chip ${t.flipV ? "on" : ""}`} onClick={() => writeValue(segment.id, "transform.flipV", !t.flipV)}>Vertical</button>
        </div>
        <span />
      </div>
    </Group>
  );
}

function VideoPanel({ segment, material, track }) {
  const [sub, setSub] = useState("basic");
  const update = useEditor((s) => s.update);
  const blends = listEffects("blend");
  const masks = listEffects("mask");
  return (
    <>
      <div className="isubtabs" style={{ padding: "0 0 8px" }}>
        {[["basic", "Basic"], ["removebg", "Cutout"], ["mask", "Mask"], ["retouch", "Retouch"]].map(([id, label]) => (
          <button key={id} className={`isubtab ${sub === id ? "on" : ""}`} onClick={() => setSub(id)}>{label}</button>
        ))}
      </div>
      {sub === "basic" && (
        <>
          <TransformGroup segment={segment} />
          <Group title="Blend">
            <SelectRow label="Mode" value={segment.blend || "normal"} options={[{ value: "normal", label: "Normal" }, ...blends.filter((b) => b.id !== "normal").map((b) => ({ value: b.id, label: b.name }))]} onChange={(blend) => update(segment.id, { blend })} />
            <PropSlider segment={segment} path="opacity" label="Opacity" min={0} max={100} scale={100} suffix="%" />
          </Group>
          <Group title="Stabilize" toggle={<Toggle on={segment.stabilize > 0} onChange={(on) => update(segment.id, { stabilize: on ? 2 : 0 })} />}>
            {segment.stabilize > 0 && (
              <div className="chips">
                {[[1, "Minimum cut"], [2, "Recommended"], [3, "Most stable"]].map(([v, label]) => <button key={v} className={`chip ${segment.stabilize === v ? "on" : ""}`} onClick={() => update(segment.id, { stabilize: v })}>{label}</button>)}
              </div>
            )}
          </Group>
          {track.main && <BackgroundGroup value={segment.background} onChange={(background) => update(segment.id, { background })} title="Canvas" />}
        </>
      )}
      {sub === "removebg" && (
        <>
          <AiActions segment={segment} material={material} mode="removebg" />
          <Group title="Chroma key" toggle={<Toggle on={Boolean(segment.chroma)} onChange={(on) => update(segment.id, { chroma: on ? { color: "#00ff00", intensity: 50, shadow: 20 } : null })} />}>
            {segment.chroma && (
              <>
                <div className="row"><label>Key color</label><ColorInput value={segment.chroma.color} onChange={(color) => update(segment.id, { chroma: { ...segment.chroma, color } })} /><span /></div>
                <SliderRow label="Intensity" value={segment.chroma.intensity} min={0} max={100} onChange={(v) => update(segment.id, { chroma: { ...segment.chroma, intensity: v } }, "chroma-i")} />
                <SliderRow label="Shadow" value={segment.chroma.shadow} min={0} max={100} onChange={(v) => update(segment.id, { chroma: { ...segment.chroma, shadow: v } }, "chroma-s")} />
              </>
            )}
          </Group>
        </>
      )}
      {sub === "mask" && (
        <Group title="Mask">
          <div className="chips" style={{ marginBottom: 10 }}>
            <button className={`chip ${!segment.mask ? "on" : ""}`} onClick={() => update(segment.id, { mask: null })}>None</button>
            {masks.map((m) => <button key={m.id} className={`chip ${segment.mask?.id === m.id ? "on" : ""}`} onClick={() => update(segment.id, { mask: { id: m.id, center: [0.5, 0.5], size: [0.5, 0.5], rotation: 0, feather: 0, invert: false, params: {} } })}>{m.name}</button>)}
          </div>
          {segment.mask && (
            <>
              <SliderRow label="Position X" value={segment.mask.center[0]} min={0} max={100} scale={100} onChange={(v) => update(segment.id, { mask: { ...segment.mask, center: [v, segment.mask.center[1]] } }, "mask-x")} />
              <SliderRow label="Position Y" value={segment.mask.center[1]} min={0} max={100} scale={100} onChange={(v) => update(segment.id, { mask: { ...segment.mask, center: [segment.mask.center[0], v] } }, "mask-y")} />
              <SliderRow label="Width" value={segment.mask.size[0]} min={1} max={200} scale={100} onChange={(v) => update(segment.id, { mask: { ...segment.mask, size: [v, segment.mask.size[1]] } }, "mask-w")} />
              <SliderRow label="Height" value={segment.mask.size[1]} min={1} max={200} scale={100} onChange={(v) => update(segment.id, { mask: { ...segment.mask, size: [segment.mask.size[0], v] } }, "mask-h")} />
              <SliderRow label="Rotate" value={segment.mask.rotation} min={-180} max={180} onChange={(v) => update(segment.id, { mask: { ...segment.mask, rotation: v } }, "mask-r")} />
              <SliderRow label="Feather" value={segment.mask.feather} min={0} max={100} onChange={(v) => update(segment.id, { mask: { ...segment.mask, feather: v } }, "mask-f")} />
              <div className="row"><label>Invert</label><Toggle on={segment.mask.invert} onChange={(invert) => update(segment.id, { mask: { ...segment.mask, invert } })} /><span /></div>
            </>
          )}
        </Group>
      )}
      {sub === "retouch" && <AiActions segment={segment} material={material} mode="retouch" />}
    </>
  );
}

function AudioPanel({ segment, material }) {
  const update = useEditor((s) => s.update);
  return (
    <>
      <Group title="Basic">
        <VolumeDb segment={segment} />
        <SliderRow label="Fade in" value={segment.fadeIn / US} min={0} max={Math.min(10, segment.duration / US / 2)} step={0.1} onChange={(v) => update(segment.id, { fadeIn: Math.round(v * US) }, "fadein")} suffix="s" />
        <SliderRow label="Fade out" value={segment.fadeOut / US} min={0} max={Math.min(10, segment.duration / US / 2)} step={0.1} onChange={(v) => update(segment.id, { fadeOut: Math.round(v * US) }, "fadeout")} suffix="s" />
      </Group>
      <Group title="Normalize loudness" toggle={<Toggle on={Boolean(segment.normalize)} onChange={(on) => update(segment.id, { normalize: on ? -14 : false })} />}>
        {segment.normalize ? (
          <div className="chips">
            {[[-23, "Broadcast −23 LUFS"], [-14, "Streaming −14 LUFS"], [-12, "Loud −12 LUFS"]].map(([v, label]) => (
              <button key={v} className={`chip ${segment.normalize === v || (segment.normalize === true && v === -14) ? "on" : ""}`} onClick={() => update(segment.id, { normalize: v })}>{label}</button>
            ))}
          </div>
        ) : null}
      </Group>
      <AiActions segment={segment} material={material} mode="audio" />
    </>
  );
}

const VOICE_EFFECTS = [
  ["none", "None"], ["chipmunk", "Chipmunk"], ["deep", "Deep"], ["robot", "Robot"], ["echo", "Echo"], ["hall", "Hall"],
  ["radio", "Radio"], ["phone", "Phone"], ["megaphone", "Megaphone"], ["underwater", "Underwater"], ["monster", "Monster"], ["vibrato", "Vibrato"],
  ["low-battery", "Low battery"], ["tremble", "Tremble"], ["synth", "Synth"],
];

function VoicePanel({ segment }) {
  const update = useEditor((s) => s.update);
  return (
    <>
      <Group title="Voice changer">
        <div className="chips">
          {VOICE_EFFECTS.map(([id, label]) => (
            <button key={id} className={`chip ${(segment.voiceEffect?.id || "none") === id ? "on" : ""}`} onClick={() => update(segment.id, { voiceEffect: id === "none" ? null : { id, amount: 60 } })}>{label}</button>
          ))}
        </div>
        {segment.voiceEffect && <SliderRow label="Amount" value={segment.voiceEffect.amount} min={0} max={100} onChange={(v) => update(segment.id, { voiceEffect: { ...segment.voiceEffect, amount: v } }, "voice")} />}
      </Group>
      <Group title="Pitch">
        <SliderRow label="Semitones" value={segment.pitch || 0} min={-12} max={12} onChange={(v) => update(segment.id, { pitch: v }, "pitch")} />
      </Group>
    </>
  );
}

function SpeedPanel({ segment, material }) {
  const commit = useEditor((s) => s.commit);
  const project = useEditor((s) => s.project);
  const update = useEditor((s) => s.update);
  const [mode, setMode] = useState(segment.speedCurve ? "curve" : "normal");
  const setSpeed = (v) => commit(ops.setSpeed(project, segment.id, v), { mergeKey: `speed:${segment.id}` });
  const speedToSlider = (v) => (v <= 1 ? ((Math.log(v) - Math.log(0.1)) / (0 - Math.log(0.1))) * 50 : 50 + (Math.log(v) / Math.log(100)) * 50);
  const sliderToSpeed = (x) => (x <= 50 ? Math.exp(Math.log(0.1) + (x / 50) * -Math.log(0.1)) : Math.exp(((x - 50) / 50) * Math.log(100)));
  return (
    <>
      <div className="isubtabs" style={{ padding: "0 0 8px" }}>
        <button className={`isubtab ${mode === "normal" ? "on" : ""}`} onClick={() => { setMode("normal"); if (segment.speedCurve) update(segment.id, { speedCurve: null }); }}>Normal</button>
        <button className={`isubtab ${mode === "curve" ? "on" : ""}`} onClick={() => setMode("curve")}>Curve</button>
      </div>
      {mode === "normal" ? (
        <Group title="Speed">
          <div className="row">
            <label>Speed</label>
            <input type="range" min={0} max={100} step={0.5} value={speedToSlider(segment.speed)} onChange={(e) => setSpeed(Math.round(sliderToSpeed(Number(e.target.value)) * 10) / 10)} />
            <span className="num" style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end" }}>{segment.speed}x</span>
          </div>
          <div className="row"><label>Duration</label><span>{(segment.duration / US).toFixed(1)}s</span><span /></div>
          {material.kind !== "image" && <div className="row"><label>Keep pitch</label><Toggle on={segment.keepPitch !== false} onChange={(keepPitch) => update(segment.id, { keepPitch })} /><span /></div>}
          <div className="chips" style={{ marginTop: 8 }}>
            {[0.5, 1, 1.5, 2, 3, 5].map((v) => <button key={v} className={`chip ${segment.speed === v ? "on" : ""}`} onClick={() => setSpeed(v)}>{v}x</button>)}
          </div>
        </Group>
      ) : (
        <Group title="Curve speed">
          <div className="mgrid">
            {[["None", null], ...Object.entries(SPEED_CURVES)].map(([name, curve]) => (
              <div key={name} className="tile" onClick={() => update(segment.id, { speedCurve: curve })}>
                <div className="thumb" style={{ borderColor: JSON.stringify(segment.speedCurve) === JSON.stringify(curve) ? "var(--accent)" : undefined }}><CurveGlyph curve={curve} /></div>
                <div className="label">{name}</div>
              </div>
            ))}
          </div>
        </Group>
      )}
    </>
  );
}

function CurveGlyph({ curve }) {
  if (!curve) return <Icon name="close" />;
  const max = Math.max(...curve.map((p) => p.v));
  const d = curve.map((p, i) => `${i ? "L" : "M"}${p.t * 80 + 4},${44 - (Math.log(p.v + 1) / Math.log(max + 1)) * 36}`).join(" ");
  return <svg viewBox="0 0 88 48" width="100%" height="100%"><path d={d} fill="none" stroke="var(--accent-2)" strokeWidth="2" /></svg>;
}

function AnimationPanel({ segment, loopLabel = false }) {
  const [which, setWhich] = useState("in");
  const update = useEditor((s) => s.update);
  const list = listAnimations(which, { text: loopLabel });
  const current = segment.animations?.[which];
  const defaultDuration = which === "combo" ? segment.duration : Math.min(500_000, segment.duration / 2);
  return (
    <>
      <div className="isubtabs" style={{ padding: "0 0 8px" }}>
        {[["in", "In"], ["out", "Out"], ["combo", loopLabel ? "Loop" : "Combo"]].map(([id, label]) => <button key={id} className={`isubtab ${which === id ? "on" : ""}`} onClick={() => setWhich(id)}>{label}</button>)}
      </div>
      <div className="mgrid">
        <div className="tile" onClick={() => update(segment.id, { animations: { [which]: null } })}>
          <div className="thumb" style={{ borderColor: !current ? "var(--accent)" : undefined }}><Icon name="close" /></div>
          <div className="label">None</div>
        </div>
        {list.map((a) => (
          <div key={a.id} className="tile" onClick={() => update(segment.id, { animations: { [which]: { id: a.id, duration: current?.duration || defaultDuration } } })}>
            <div className="thumb" style={{ borderColor: current?.id === a.id ? "var(--accent)" : undefined }}><AnimGlyph anim={a} /></div>
            <div className="label">{a.name}</div>
          </div>
        ))}
      </div>
      {list.length === 0 && <div className="empty">Animations load from the effects library.</div>}
      {current && (
        <Group title="Duration">
          <SliderRow label="Length" value={current.duration / US} min={0.1} max={Math.max(0.2, segment.duration / US)} step={0.1} suffix="s"
            onChange={(v) => update(segment.id, { animations: { [which]: { ...current, duration: Math.round(v * US) } } }, `anim-${which}`)} />
        </Group>
      )}
    </>
  );
}

// A tiny animated square showing what an animation does.
function AnimGlyph({ anim }) {
  const [p, setP] = useState(0);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (!hover) return;
    let frame;
    const start = performance.now();
    const loop = () => {
      setP(((performance.now() - start) / 900) % 1);
      frame = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(frame);
  }, [hover]);
  let d = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  try {
    d = { ...d, ...anim.transform(hover ? p : 0.6, { duration: 0.5 }) };
  } catch {}
  return (
    <div onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: 26, height: 26, borderRadius: 5, background: "var(--accent-2)", opacity: d.opacity, transform: `translate(${d.x * 30}px, ${d.y * 18}px) scale(${d.scale}) rotate(${d.rotation}deg)` }} />
    </div>
  );
}

const ADJUST_ROWS = [
  ["Color", [["temperature", "Temperature"], ["tint", "Tint"], ["saturation", "Saturation"], ["hue", "Hue"]]],
  ["Lightness", [["brightness", "Brightness"], ["exposure", "Exposure"], ["contrast", "Contrast"], ["highlights", "Highlights"], ["shadows", "Shadows"], ["whites", "Whites"], ["blacks", "Blacks"], ["lightSensation", "Light sensation"]]],
  ["Effects", [["sharpen", "Sharpen", 0], ["clarity", "Clarity", 0], ["fade", "Fade", 0], ["vignette", "Vignette", 0], ["grain", "Grain", 0]]],
];

function AdjustPanel({ segment }) {
  const update = useEditor((s) => s.update);
  const filters = listEffects("filter");
  const adjust = segment.adjust || DEFAULT_ADJUST;
  return (
    <>
      <Group title="Filter">
        <SelectRow label="Look" value={segment.filter?.id || ""} options={[{ value: "", label: "None" }, ...filters.filter((f) => f.id !== "lut").map((f) => ({ value: f.id, label: f.name }))]} onChange={(id) => update(segment.id, { filter: id ? { id, intensity: segment.filter?.intensity ?? 100 } : null })} />
        {segment.filter && <SliderRow label="Intensity" value={segment.filter.intensity ?? 100} min={0} max={100} onChange={(v) => update(segment.id, { filter: { ...segment.filter, intensity: v } }, "filter-i")} />}
      </Group>
      {ADJUST_ROWS.map(([title, rows]) => (
        <Group key={title} title={title} right={<button className="btn ghost" style={{ height: 22 }} onClick={() => update(segment.id, { adjust: Object.fromEntries(rows.map(([k]) => [k, 0])) })}>Reset</button>}>
          {rows.map(([key, label, min = -100]) => <PropSlider key={key} segment={{ ...segment, adjust }} path={`adjust.${key}`} label={label} min={min} max={100} />)}
        </Group>
      ))}
    </>
  );
}

const FONTS = ["Inter", "Helvetica Neue", "Arial Black", "Georgia", "Times New Roman", "Courier New", "Futura", "Avenir Next", "Gill Sans", "Impact", "Didot", "Baskerville", "Menlo", "Marker Felt", "Chalkboard SE", "Noteworthy", "Papyrus", "Rockwell", "Optima", "American Typewriter"];

function TextPanel({ segment, material }) {
  const updateMaterial = useEditor((s) => s.updateMaterial);
  const style = { ...DEFAULT_TEXT_STYLE, ...(material.style || {}) };
  const setStyle = (patch, key) => updateMaterial(material.id, { style: { ...style, ...patch } }, key);
  return (
    <>
      <Group title="Text">
        <textarea className="text-edit" value={material.text ?? ""} onChange={(e) => updateMaterial(material.id, { text: e.target.value, name: e.target.value.slice(0, 30) }, "text")} />
      </Group>
      <Group title="Font">
        <SelectRow label="Font" value={style.font.split(",")[0]} options={FONTS} onChange={(f) => setStyle({ font: `${f}, sans-serif` })} />
        <SliderRow label="Size" value={style.size} min={8} max={300} onChange={(v) => setStyle({ size: v }, "size")} />
        <div className="row">
          <label>Style</label>
          <div className="chips">
            <button className={`chip ${style.bold ? "on" : ""}`} onClick={() => setStyle({ bold: !style.bold })}><b>B</b></button>
            <button className={`chip ${style.italic ? "on" : ""}`} onClick={() => setStyle({ italic: !style.italic })}><i>I</i></button>
            <button className={`chip ${style.underline ? "on" : ""}`} onClick={() => setStyle({ underline: !style.underline })}><u>U</u></button>
            {[["none", "Aa"], ["upper", "AA"], ["lower", "aa"], ["title", "Ab"]].map(([c, l]) => <button key={c} className={`chip ${style.case === c ? "on" : ""}`} onClick={() => setStyle({ case: c })}>{l}</button>)}
          </div>
          <span />
        </div>
        <div className="row"><label>Color</label><ColorInput value={style.color} onChange={(color) => setStyle({ color }, "color")} /><span /></div>
        <SliderRow label="Letter spacing" value={style.letterSpacing} min={-10} max={60} onChange={(v) => setStyle({ letterSpacing: v }, "ls")} />
        <SliderRow label="Line spacing" value={style.lineHeight} min={0.6} max={3} step={0.05} onChange={(v) => setStyle({ lineHeight: v }, "lh")} />
        <div className="row">
          <label>Align</label>
          <div className="chips">{["left", "center", "right"].map((a) => <button key={a} className={`chip ${style.align === a ? "on" : ""}`} onClick={() => setStyle({ align: a })}>{a[0].toUpperCase() + a.slice(1)}</button>)}</div>
          <span />
        </div>
      </Group>
      <Group title="Stroke" toggle={<Toggle on={Boolean(style.stroke)} onChange={(on) => setStyle({ stroke: on ? { color: "#000000", width: 4 } : null })} />}>
        {style.stroke && <>
          <div className="row"><label>Color</label><ColorInput value={style.stroke.color} onChange={(color) => setStyle({ stroke: { ...style.stroke, color } }, "sc")} /><span /></div>
          <SliderRow label="Width" value={style.stroke.width} min={0} max={30} onChange={(v) => setStyle({ stroke: { ...style.stroke, width: v } }, "sw")} />
        </>}
      </Group>
      <Group title="Background" toggle={<Toggle on={Boolean(style.background)} onChange={(on) => setStyle({ background: on ? { color: "#000000", opacity: 0.7, radius: 8, padding: 16 } : null })} />}>
        {style.background && <>
          <div className="row"><label>Color</label><ColorInput value={style.background.color} onChange={(color) => setStyle({ background: { ...style.background, color } }, "bc")} /><span /></div>
          <SliderRow label="Opacity" value={style.background.opacity} min={0} max={100} scale={100} onChange={(v) => setStyle({ background: { ...style.background, opacity: v } }, "bo")} />
          <SliderRow label="Corner" value={style.background.radius} min={0} max={60} onChange={(v) => setStyle({ background: { ...style.background, radius: v } }, "br")} />
        </>}
      </Group>
      <Group title="Shadow" toggle={<Toggle on={Boolean(style.shadow)} onChange={(on) => setStyle({ shadow: on ? { color: "#000000", opacity: 0.6, blur: 8, distance: 5, angle: 45 } : null })} />}>
        {style.shadow && <>
          <div className="row"><label>Color</label><ColorInput value={style.shadow.color} onChange={(color) => setStyle({ shadow: { ...style.shadow, color } }, "shc")} /><span /></div>
          <SliderRow label="Opacity" value={style.shadow.opacity} min={0} max={100} scale={100} onChange={(v) => setStyle({ shadow: { ...style.shadow, opacity: v } }, "sho")} />
          <SliderRow label="Blur" value={style.shadow.blur} min={0} max={60} onChange={(v) => setStyle({ shadow: { ...style.shadow, blur: v } }, "shb")} />
          <SliderRow label="Distance" value={style.shadow.distance} min={0} max={60} onChange={(v) => setStyle({ shadow: { ...style.shadow, distance: v } }, "shd")} />
          <SliderRow label="Angle" value={style.shadow.angle} min={-180} max={180} onChange={(v) => setStyle({ shadow: { ...style.shadow, angle: v } }, "sha")} />
        </>}
      </Group>
      <Group title="Glow" toggle={<Toggle on={Boolean(style.glow)} onChange={(on) => setStyle({ glow: on ? { color: style.color, size: 16 } : null })} />}>
        {style.glow && <>
          <div className="row"><label>Color</label><ColorInput value={style.glow.color} onChange={(color) => setStyle({ glow: { ...style.glow, color } }, "gc")} /><span /></div>
          <SliderRow label="Size" value={style.glow.size} min={0} max={80} onChange={(v) => setStyle({ glow: { ...style.glow, size: v } }, "gs")} />
        </>}
      </Group>
      <TransformGroup segment={segment} />
    </>
  );
}

function EffectPanel({ segment, material }) {
  const update = useEditor((s) => s.update);
  const effect = listEffects("video").find((e) => e.id === material.effectId);
  if (!effect) return <div className="empty">Effect not found in the library.</div>;
  const params = { ...(segment.params || {}) };
  return (
    <Group title={effect.name}>
      {(effect.params || []).map((p) =>
        p.type === "range" ? (
          <SliderRow key={p.key} label={p.label} value={params[p.key] ?? p.default} min={p.min} max={p.max} step={p.step || 1} onChange={(v) => update(segment.id, { params: { ...params, [p.key]: v } }, `fx-${p.key}`)} />
        ) : p.type === "color" ? (
          <div key={p.key} className="row"><label>{p.label}</label><ColorInput value={params[p.key] ?? p.default} onChange={(v) => update(segment.id, { params: { ...params, [p.key]: v } })} /><span /></div>
        ) : null,
      )}
      {!effect.params?.length && <div style={{ color: "var(--text-3)" }}>This effect has no settings.</div>}
    </Group>
  );
}

function FilterTrackPanel({ segment, material }) {
  const update = useEditor((s) => s.update);
  return (
    <Group title={material.name || "Filter"}>
      <SliderRow label="Intensity" value={segment.intensity ?? 100} min={0} max={100} onChange={(v) => update(segment.id, { intensity: v }, "filter-i")} />
    </Group>
  );
}

function TransitionPanel({ segment }) {
  const update = useEditor((s) => s.update);
  const list = listEffects("transition");
  const current = segment.transition;
  return (
    <>
      <Group title="Transition">
        <SelectRow label="Type" value={current?.id || ""} options={[{ value: "", label: "None" }, ...list.map((t) => ({ value: t.id, label: t.name }))]} onChange={(id) => update(segment.id, { transition: id ? { id, duration: current?.duration || 500_000 } : null })} />
        {current && <SliderRow label="Duration" value={current.duration / US} min={0.1} max={Math.max(0.2, segment.duration / US / 2)} step={0.1} suffix="s" onChange={(v) => update(segment.id, { transition: { ...current, duration: Math.round(v * US) } }, "tr-d")} />}
      </Group>
      {current && <button className="btn" onClick={() => {
        const s = useEditor.getState();
        let project = s.project;
        const main = project.tracks.find((t) => t.main);
        for (const seg of main.segments.slice(0, -1)) project = ops.updateSegment(project, seg.id, { transition: { ...current } });
        s.commit(project, { label: "Apply transition to all" });
      }}>Apply to all</button>}
    </>
  );
}

function MultiSelect() {
  const selection = useEditor((s) => s.selection);
  const s = useEditor();
  return (
    <>
      <Group title="Selected clips">
        <div style={{ color: "var(--text-2)", marginBottom: 10 }}>{selection.length} clips</div>
        <SliderRow label="Volume" value={1} min={0} max={400} scale={100} suffix="%" onChange={(v) => s.updateSelected({ volume: v }, "vol")} />
        <SliderRow label="Opacity" value={1} min={0} max={100} scale={100} suffix="%" onChange={(v) => s.updateSelected({ opacity: v }, "op")} />
      </Group>
      <button className="btn" onClick={s.deleteSelection}><Icon name="trash" /> Delete</button>
    </>
  );
}

export const _fmt = formatTimecode;
export const _bridge = bridge;

// Volume shown in dB from -60 to +20 (stored as linear gain).
function VolumeDb({ segment }) {
  const gain = useLiveValue(segment, "volume");
  const db = gain <= 0.001 ? -60 : Math.max(-60, Math.min(20, 20 * Math.log10(gain)));
  return (
    <SliderRow label="Volume" value={Math.round(db * 10) / 10} min={-60} max={20} step={0.1} suffix="dB"
      onChange={(v) => writeValue(segment.id, "volume", v <= -60 ? 0 : Math.pow(10, v / 20))}
      keyframe={<KeyframeButton segment={segment} path="volume" />} />
  );
}
