// Contents of the Text and Captions tabs of the material panel.

import { useMemo, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { US } from "../../engine/project.js";
import { TEXT_EFFECTS, DECORATION_RESET } from "../../engine/captions/effects.js";
import { TEXT_TEMPLATES } from "../../engine/captions/templates.js";
import { CAPTION_TEMPLATES, getCaptionTemplate } from "../../engine/captions/caption-templates.js";
import { deleteCaptions, listCaptions, scriptToCues } from "../../engine/captions/model.js";
import { autoHighlight } from "../../engine/captions/keywords.js";
import { maxCharsFor } from "../../engine/captions/language.js";
import { decodeSubtitleBytes, IMPORT_EXTENSIONS, pairBilingual, parseSubtitleFile } from "../../engine/subtitles.js";
import { addCaptionCues, addTemplate, addText, applyCaptionTemplate, commit, newTextFields, templateFields } from "./actions.js";
import { Checkbox, Combo, Row } from "./controls.jsx";
import { TextIcon } from "./icons.jsx";
import { TextPreview } from "./Preview.jsx";
import { ExportCaptions } from "./ExportCaptions.jsx";
import { deletePreset, useUserPresets } from "./userPresets.js";
import "./text.css";

// sub: add | effects | presets | auto | import | lyrics (Text tab);
//      captions | auto | templates | lyrics (Captions tab; "import" there is
//      "Add captions", pass tab="captions").
export function TextMaterial({ sub, tab = "text" }) {
  if (sub === "add") return <AddText />;
  if (sub === "effects") return <EffectCards />;
  if (sub === "presets") return <TemplateCards />;
  if (sub === "auto") return <AutoCaptions />;
  if (sub === "lyrics") return <AutoCaptions lyrics />;
  if (sub === "templates") return <CaptionTemplates />;
  if (sub === "import") return tab === "captions" ? <AddCaptions /> : <LocalCaptions />;
  return <AddCaptions />;
}

function drag(event, generate) {
  event.dataTransfer.setData("application/x-openedit", JSON.stringify({ generate }));
  event.dataTransfer.effectAllowed = "copy";
}

function Card({ label, generate, onAdd, onRemove, children }) {
  return (
    <div className="txt-cardcell">
      <div className="txt-card" role="button" tabIndex={0} title={label} draggable onDragStart={(e) => drag(e, generate)} onClick={onAdd} onKeyDown={(e) => e.key === "Enter" && onAdd()}>
        {children}
        <span className="plus" title="Add to track"><TextIcon name="plus" size={12} /></span>
        {onRemove && <button type="button" className="remove" title="Delete preset" onClick={(e) => { e.stopPropagation(); onRemove(); }}><TextIcon name="close" size={10} /></button>}
      </div>
      {label && <div className="txt-cardname">{label}</div>}
    </div>
  );
}

function AddText() {
  const presets = useUserPresets();
  const basic = newTextFields();
  return (
    <div className="txt-material">
      <div className="txt-cards">
        <Card generate={{ kind: "text", fields: basic, duration: 3 * US }} onAdd={() => addText(newTextFields())}>
          <span className="txt-defaultname">Default text</span>
        </Card>
      </div>
      <div className="txt-section">My presets</div>
      {presets.length ? (
        <div className="txt-cards">
          {presets.map((preset) => {
            const fields = newTextFields({ name: preset.name, text: preset.text || "Default text", style: preset.style });
            return (
              <Card key={preset.id} label={preset.name} generate={{ kind: "text", fields, duration: 3 * US }} onAdd={() => addText(structuredClone(fields))} onRemove={() => deletePreset(preset.id)}>
                <TextPreview material={{ kind: "text", ...fields, text: "Text" }} size={80} />
              </Card>
            );
          })}
        </div>
      ) : (
        <div className="txt-empty">No presets yet. Use "Save as preset" on a text clip.</div>
      )}
    </div>
  );
}

function Search({ value, onChange, placeholder }) {
  return (
    <div className="txt-search wide">
      <TextIcon name="search" size={14} />
      <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
    </div>
  );
}

function Sections({ items, group, render }) {
  const groups = [...new Set(items.map(group))];
  if (!items.length) return <div className="txt-empty">No content</div>;
  return groups.map((name) => (
    <div key={name}>
      <div className="txt-section">{name}</div>
      <div className="txt-cards">{items.filter((i) => group(i) === name).map(render)}</div>
    </div>
  ));
}

function EffectCards() {
  const [query, setQuery] = useState("");
  const items = TEXT_EFFECTS.filter((e) => `${e.name} ${e.group}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="txt-material">
      <Search value={query} onChange={setQuery} placeholder="Search text effects by colour or style" />
      <Sections items={items} group={(e) => e.group} render={(effect) => {
        const make = () => newTextFields({ name: effect.name, style: { ...DECORATION_RESET, ...effect.style, size: 160, bold: true } });
        return (
          <Card key={effect.id} label={effect.name} generate={{ kind: "text", fields: make(), duration: 3 * US }} onAdd={() => addText(make())}>
            <TextPreview material={{ kind: "text", text: "Aa", style: { ...effect.style, size: 200, bold: true } }} size={80} />
          </Card>
        );
      }} />
    </div>
  );
}

function TemplateCards() {
  const [query, setQuery] = useState("");
  const items = TEXT_TEMPLATES.filter((t) => `${t.name} ${t.category}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="txt-material">
      <Search value={query} onChange={setQuery} placeholder="Search text templates" />
      <Sections items={items} group={(t) => t.category} render={(tpl) => (
        <Card key={tpl.id} label={tpl.name} generate={{ kind: "text", fields: templateFields(tpl), duration: tpl.duration * US, transform: tpl.place }} onAdd={() => addTemplate(tpl.id)}>
          <TextPreview material={{ kind: "text", ...templateFields(tpl) }} segment={{ duration: tpl.duration * US }} animate size={82} />
        </Card>
      )} />
    </div>
  );
}

const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], { type: "language" }) : null;
const languageName = (code) => names?.of(code) || code;
const SPEECH_LANGUAGES = ["en", "zh", "es", "fr", "de", "ja", "ko", "pt", "it", "ru", "ar", "hi", "ur", "id", "tr", "vi", "th", "nl", "pl", "uk", "cs", "da", "el", "fi", "he", "hu", "ms", "no", "ro", "sk", "sv", "bg", "ca", "hr", "lt", "lv", "sl", "et", "fa", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "sw", "tl"];
const LYRIC_LANGUAGES = ["en", "zh", "hi", "id", "ja", "ko", "pt", "es"];
const options = (codes) => codes.map((code) => ({ value: code, label: languageName(code) }));

// Every audible clip on the timeline, as the recogniser wants it.
function audioSegments(project, preferAudioTracks) {
  const all = [];
  for (const track of project.tracks) {
    if (track.muted) continue;
    for (const seg of track.segments) {
      const m = project.materials[seg.materialId];
      if (seg.disabled || !m?.path || m.tts) continue;
      if (!(m.kind === "audio" || (m.kind === "video" && m.hasAudio !== false))) continue;
      all.push({ kind: track.kind, path: m.path, start: seg.start, duration: seg.duration, sourceStart: seg.sourceStart, speed: seg.speed, reverse: seg.reverse });
    }
  }
  const music = all.filter((s) => s.kind === "audio");
  return (preferAudioTracks && music.length ? music : all).map(({ kind, ...rest }) => rest);
}

function AutoCaptions({ lyrics = false }) {
  const [language, setLanguage] = useState(lyrics ? "en" : "auto");
  const [keywords, setKeywords] = useState(false);
  const [fillers, setFillers] = useState(false);
  const [replace, setReplace] = useState(true);
  const [templateId, setTemplateId] = useState("plain");
  const [showTemplates, setShowTemplates] = useState(false);
  const [status, setStatus] = useState(null);
  const ai = bridge.ai;
  const busy = status && !status.error && !status.done;

  const generate = async () => {
    const segments = audioSegments(useEditor.getState().project, lyrics);
    if (!segments.length) return setStatus({ error: "There is no audio on the timeline to recognise." });
    setStatus({ message: "Preparing audio...", progress: 0 });
    const off = ai.onProgress?.((p) => p.task === "captions" && setStatus({ message: p.message || "Recognizing...", progress: p.progress }));
    try {
      const code = language === "auto" ? null : language;
      const result = await ai.captions({ segments, language: code, quality: lyrics ? "accurate" : undefined, ...(code ? { maxChars: maxCharsFor(code) } : {}) });
      if (!result.cues?.length) throw new Error("No speech was recognized.");
      // Recognition takes a while: work on the project as it is now.
      let project = useEditor.getState().project;
      if (replace) {
        const old = listCaptions(project).filter((c) => Boolean(c.material.lyric) === lyrics).map((c) => c.segment.id);
        if (old.length) {
          project = deleteCaptions(project, old);
          commit(project, lyrics ? "Delete lyrics" : "Delete captions");
        }
      }
      const template = getCaptionTemplate(templateId);
      const ids = addCaptionCues(result.cues, { style: template.style, y: template.y, captionAnim: template.captionAnim, templateId: template.id, lyrics, language: result.language || code }, lyrics ? "Auto lyrics" : "Auto captions");
      if (keywords) commit(autoHighlight(useEditor.getState().project, ids), "Highlight keywords");
      useEditor.setState({ inspectorTab: "captions", captionView: fillers ? "fillers" : "list" });
      setStatus({ done: true, message: `Added ${ids.length} ${lyrics ? "lyric lines" : "captions"}.` });
    } catch (error) {
      setStatus({ error: error.message });
    } finally {
      off?.();
    }
  };

  return (
    <div className="txt-material txt-form">
      <div className="txt-formbody">
        <div className="txt-intro">{lyrics ? "Recognize lyrics in the music to generate captions automatically." : "Recognize speech in the video to generate captions automatically."}</div>
        <Row label={lyrics ? "Lyrics language" : "Spoken language"}>
          <Combo value={language} onChange={setLanguage} searchable={!lyrics} options={lyrics ? options(LYRIC_LANGUAGES) : [{ value: "auto", label: "Auto detect" }, ...options(SPEECH_LANGUAGES)]} />
        </Row>
        {!lyrics && (
          <>
            <Checkbox checked={keywords} onChange={setKeywords} label="Auto highlight keywords" />
            <Checkbox checked={fillers} onChange={setFillers} label="Identify filler words" />
          </>
        )}
        <div className="txt-plainhead">
          <span>Caption template</span>
          <button type="button" className="txt-link" onClick={() => setShowTemplates(!showTemplates)}>{showTemplates ? "Hide" : "Show"}</button>
        </div>
        {showTemplates && <CaptionTemplateGrid selected={templateId} onPick={(t) => setTemplateId(t.id)} />}
        {!ai && <div className="txt-note">Recognition runs in the desktop app.</div>}
        {status && <div className={status.error ? "txt-error" : "txt-note"}>{status.error || status.message}</div>}
        {busy && status.progress != null && <div className="txt-progress"><i style={{ width: `${Math.round(status.progress * 100)}%` }} /></div>}
      </div>
      <div className="txt-formfoot">
        <Checkbox checked={replace} onChange={setReplace} label={lyrics ? "Delete current lyrics" : "Delete current captions"} />
        <button type="button" className="txt-btn primary" style={{ minWidth: 76, height: 22 }} disabled={!ai || busy} onClick={generate}>Generate</button>
      </div>
    </div>
  );
}

function CaptionTemplateGrid({ selected, onPick }) {
  return (
    <div className="txt-cards">
      {CAPTION_TEMPLATES.map((t) => (
        <div key={t.id} className="txt-cardcell">
          <button type="button" className={`txt-card ${selected === t.id ? "on" : ""}`} title={t.name} onClick={() => onPick(t)}>
            <TextPreview
              material={{ kind: "text", text: "Your words", style: { ...t.style, size: 130, maxWidth: 0.35 } }}
              segment={{ duration: 2_000_000, captionAnim: t.captionAnim, words: [{ start: 0, end: 900_000, text: "Your" }, { start: 900_000, end: 1_900_000, text: "words" }] }}
              at={1_300_000} animate size={80} />
          </button>
          <div className="txt-cardname">{t.name}</div>
        </div>
      ))}
    </div>
  );
}

function CaptionTemplates() {
  const [selected, setSelected] = useState(null);
  const count = useEditor((s) => listCaptions(s.project).length);
  return (
    <div className="txt-material">
      {!count && <div className="txt-note">Add captions first, then pick a look for all of them.</div>}
      <CaptionTemplateGrid selected={selected} onPick={(t) => {
        if (!count) return useEditor.getState().showToast("Add captions first.");
        setSelected(t.id);
        applyCaptionTemplate(t);
      }} />
    </div>
  );
}

async function readCaptionFile(file) {
  if (!IMPORT_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(`.${String(ext).replace(/^\./, "")}`))) throw new Error("Supported file formats: SRT, VTT, LRC, ASS and TXT.");
  const parsed = parseSubtitleFile(decodeSubtitleBytes(new Uint8Array(await file.arrayBuffer())));
  if (!parsed.cues.length) throw new Error("No captions were found in that file.");
  return { ...parsed, cues: pairBilingual(parsed.cues), name: file.name };
}

function addParsed(parsed) {
  const ids = addCaptionCues(parsed.cues, {}, "Import captions");
  useEditor.setState({ inspectorTab: "captions" });
  const toast = useEditor.getState().showToast;
  toast(parsed.failed ? "Couldn't import some of the captions" : `Added ${ids.length} captions.`);
}

function useCaptionPicker(onFile) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const read = async (file) => {
    if (!file) return;
    try {
      onFile(await readCaptionFile(file));
    } catch (error) {
      useEditor.getState().showToast(error.message);
    }
  };
  const element = <input ref={input} type="file" hidden accept=".srt,.vtt,.lrc,.ass,.ssa,.txt" onChange={(e) => { read(e.target.files[0]); e.target.value = ""; }} />;
  const dropProps = {
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(false);
      read(e.dataTransfer.files[0]);
    },
  };
  return { element, dropProps, over, open: () => input.current.click() };
}

function LocalCaptions() {
  const [parsed, setParsed] = useState(null);
  const picker = useCaptionPicker(setParsed);
  const count = useEditor((s) => listCaptions(s.project).length);
  return (
    <div className={`txt-material ${picker.over ? "dragover" : ""}`} {...picker.dropProps}>
      {picker.element}
      <button type="button" className="txt-import" onClick={picker.open}>
        <TextIcon name="import" size={24} />
        <b>Import file</b>
        <span>Supported file formats: SRT, LRC, and ASS. Up to 3 MB.</span>
      </button>
      {parsed && (
        <div className="txt-preview">
          <div className="txt-plainhead"><span>{parsed.name}</span><span className="txt-muted">{parsed.cues.length} captions</span></div>
          <div className="txt-previewlist">
            {parsed.cues.slice(0, 200).map((cue, i) => (
              <div key={i}><span className="txt-muted">{(cue.start / US).toFixed(1)}s</span><span>{cue.text}{cue.sub ? ` / ${cue.sub}` : ""}</span></div>
            ))}
          </div>
          <button type="button" className="txt-btn primary" onClick={() => { addParsed(parsed); setParsed(null); }}>Add to track</button>
        </div>
      )}
      {count > 0 && (
        <>
          <div className="txt-section">Export captions</div>
          <ExportCaptions />
        </>
      )}
    </div>
  );
}

function AddCaptions() {
  const count = useEditor((s) => listCaptions(s.project).length);
  const picker = useCaptionPicker(addParsed);
  const [script, setScript] = useState(null);
  const manual = () => setScript("");
  const confirm = () => {
    const s = useEditor.getState();
    const cues = script.trim() ? scriptToCues(script, { start: s.time }) : [{ start: s.time, end: s.time + 3 * US, text: "" }];
    addCaptionCues(cues, {}, "Add captions");
    useEditor.setState({ inspectorTab: "captions", captionView: "list" });
    setScript(null);
  };
  return (
    <div className={`txt-material ${picker.over ? "dragover" : ""}`} {...picker.dropProps}>
      {picker.element}
      {count ? (
        <>
          <div className="txt-capbuttons">
            <button type="button" onClick={manual}><TextIcon name="script" />Enter captions manually</button>
            <button type="button" onClick={picker.open}><TextIcon name="import" />Import caption file</button>
          </div>
          <div className="txt-section">Caption templates</div>
          <CaptionTemplates />
        </>
      ) : (
        <div className="txt-twocards">
          <div>
            <b>Enter captions manually</b>
            <span>Add and edit your captions.</span>
            <button type="button" className="txt-btn" onClick={manual}>Enter</button>
          </div>
          <div>
            <b>Import caption file</b>
            <span>Supported file formats: SRT, LRC, and ASS.</span>
            <button type="button" className="txt-btn" onClick={picker.open}>Import</button>
          </div>
        </div>
      )}
      {script != null && (
        <div className="txt-modal" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") setScript(null); }}>
          <div>
            <b>Enter captions manually</b>
            <textarea autoFocus value={script} placeholder="Type or paste your script. It is split into captions at the playhead." onChange={(e) => setScript(e.target.value)} />
            <span>
              <button type="button" className="txt-btn" onClick={() => setScript(null)}>Cancel</button>
              <button type="button" className="txt-btn primary" onClick={confirm}>Confirm</button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
