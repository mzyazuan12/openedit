// The "Captions" tab: every caption in time order, editable in place.

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { hub } from "../hub.js";
import { formatTimecode, US } from "../../engine/project.js";
import { deleteCaptions, findMatches, insertCaptionAfter, listCaptions, mergeCaptions, replaceInCaptions, shiftCaptions, splitCaption } from "../../engine/captions/model.js";
import { autoHighlight, clearKeywords, toggleKeyword } from "../../engine/captions/keywords.js";
import { cutRanges, detectFillers, removeFillers, MIN_PAUSE } from "../../engine/captions/fillers.js";
import { normalizeWord } from "../../engine/captions/layout.js";
import { commit, editText } from "./actions.js";
import { Checkbox, ValueBox } from "./controls.jsx";
import { TextIcon } from "./icons.jsx";
import { ExportCaptions } from "./ExportCaptions.jsx";

const project = () => useEditor.getState().project;

function goto(caption, play = false) {
  const s = useEditor.getState();
  s.select([caption.segment.id]);
  s.setTime(caption.start);
  if (play && hub.player) {
    hub.player.seek(caption.start);
    hub.player.toggle();
  }
}

export function CaptionList() {
  const value = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const playingId = useEditor((s) => listPlaying(s));
  const captions = useMemo(() => listCaptions(value), [value]);
  const view = useEditor((s) => s.captionView) || "list"; // list | fillers
  const setView = (captionView) => useEditor.setState({ captionView });
  const [search, setSearch] = useState(false);
  const [bilingual, setBilingual] = useState(false);
  const [cutVideo, setCutVideo] = useState(false);
  const [tools, setTools] = useState(false);
  const picked = useRef(null); // text selected in a row, for keyword marking
  const showSub = bilingual || captions.some((c) => c.sub);
  const hasKeywords = captions.some((c) => c.material.keywords?.length);
  const fillers = view === "fillers";
  const lyrics = captions.length > 0 && captions.every((c) => c.material.lyric);

  const highlight = () => {
    const word = picked.current;
    if (word) {
      let next = project();
      for (const part of word.text.split(/\s+/)) if (normalizeWord(part)) next = toggleKeyword(next, word.segmentId, part);
      return commit(next, "Highlight keyword");
    }
    commit(hasKeywords ? clearKeywords(project()) : autoHighlight(project()), "Highlight keywords");
  };

  const remove = (caption) => {
    if (cutVideo) {
      const next = cutRanges(project(), [{ start: caption.start, end: caption.end }]);
      return commit(next, "Cut caption and video", null, { base: next });
    }
    commit(deleteCaptions(project(), [caption.segment.id]), "Delete caption");
  };

  return (
    <div className="txt-captions">
      {search && !fillers ? (
        <FindReplace onClose={() => setSearch(false)} />
      ) : (
        <div className="txt-caphead">
          <button type="button" className={`txt-headbtn ${hasKeywords ? "on" : ""}`} title="Highlight keywords" disabled={fillers} onMouseDown={(e) => e.preventDefault()} onClick={highlight}><TextIcon name="keyword" size={18} /></button>
          <button type="button" className={`txt-headbtn ${fillers ? "on" : ""}`} title="Remove filler words" onClick={() => setView(fillers ? "list" : "fillers")}><TextIcon name="filler" size={18} /></button>
          <span className="txt-headsep" />
          <button type="button" className={`txt-headbtn small ${showSub ? "on" : ""}`} title={fillers ? "Close Remove filler words to use bilingual captions" : "Bilingual captions"} disabled={fillers} onClick={() => setBilingual(!bilingual)}><TextIcon name="bilingual" size={18} /></button>
          <button type="button" className="txt-headbtn small" title={fillers ? "Close Remove filler words to use find and replace" : "Find and replace"} disabled={fillers} onClick={() => setSearch(true)}><TextIcon name="replace" size={18} /></button>
          <button type="button" className={`txt-headbtn small ${cutVideo ? "on" : ""}`} title={cutVideo ? "Deleting a caption also cuts the video (on)" : "Cut the video too when a caption is deleted"} onClick={() => setCutVideo(!cutVideo)}><TextIcon name="trashclick" size={18} /></button>
        </div>
      )}
      {fillers ? (
        <FillerView onDone={() => setView("list")} />
      ) : (
        <div className="txt-caplist">
          {captions.map((caption, i) => (
            <CaptionRow
              key={caption.segment.id}
              index={i}
              caption={caption}
              next={captions[i + 1]}
              previous={captions[i - 1]}
              playing={caption.segment.id === playingId}
              selected={selection.includes(caption.segment.id)}
              showSub={showSub}
              picked={picked}
              onDelete={remove}
            />
          ))}
          {!captions.length && <div className="txt-empty">No captions yet.</div>}
        </div>
      )}
      {tools && !fillers && <Tools captions={captions} />}
      <div className="txt-capfoot">
        <button type="button" className="txt-link" onClick={() => setTools(!tools)}>{tools ? "Hide timing and export" : "Timing and export"}</button>
        <span className="txt-muted">{captions.length} {lyrics ? "lyric lines" : "captions"}</span>
        <button type="button" className="txt-btn" disabled={fillers} onClick={() => setSearch(true)}>Find and replace</button>
      </div>
    </div>
  );
}

function listPlaying(s) {
  for (const track of s.project.tracks) {
    if (track.kind !== "text") continue;
    const hit = track.segments.find((seg) => s.time >= seg.start && s.time < seg.start + seg.duration && s.project.materials[seg.materialId]?.caption);
    if (hit) return hit.id;
  }
  return null;
}

const Field = memo(function Field({ value, placeholder, className, onChange, onKeyDown, onSelectText, onFocus }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea ref={ref} rows={1} className={className} value={value} placeholder={placeholder} spellCheck={false}
      onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} onFocus={onFocus}
      onSelect={(e) => onSelectText?.(e.target.value.slice(e.target.selectionStart, e.target.selectionEnd).trim())} />
  );
});

function CaptionRow({ index, caption, previous, next, playing, selected, showSub, picked, onDelete }) {
  const id = caption.segment.id;
  const row = useRef(null);
  useEffect(() => {
    if (playing) row.current?.scrollIntoView({ block: "nearest" });
  }, [playing]);
  const kind = caption.material.lyric ? "lyrics" : "caption";

  const keys = (event) => {
    event.stopPropagation();
    const { selectionStart, selectionEnd, value } = event.target;
    if (event.key === "Escape") return event.target.blur();
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const result = splitCaption(project(), id, selectionStart);
      if (result.segmentId) commit(result.project, "Split caption", null, { select: [result.segmentId] });
      return undefined;
    }
    if (event.key === "Backspace" && selectionStart === 0 && selectionEnd === 0 && previous) {
      event.preventDefault();
      return commit(mergeCaptions(project(), previous.segment.id, id), "Merge captions", null, { select: [previous.segment.id] });
    }
    if (event.key === "Delete" && selectionStart === value.length && next) {
      event.preventDefault();
      return commit(mergeCaptions(project(), id, next.segment.id), "Merge captions", null, { select: [id] });
    }
    return undefined;
  };
  const focus = () => {
    if (!selected) goto(caption);
  };
  const marked = caption.material.keywords?.length ? caption.text.split(/\s+/).filter((w) => caption.material.keywords.includes(normalizeWord(w))) : [];

  return (
    <div ref={row} className={`txt-caprow ${playing ? "playing" : ""} ${selected ? "selected" : ""}`}>
      <button type="button" className="txt-capindex" title={`${formatTimecode(caption.start, 30)} - ${formatTimecode(caption.end, 30)}. Click to select, double-click to play.`} onClick={() => goto(caption)} onDoubleClick={() => goto(caption, true)}>{index + 1}</button>
      <div className="txt-capfields">
        <Field className="main" value={caption.text} placeholder={`Enter main ${kind}`} onChange={(v) => editText(id, v)} onKeyDown={keys} onFocus={focus}
          onSelectText={(text) => (picked.current = text ? { segmentId: id, text } : null)} />
        {showSub && <Field className="sub" value={caption.sub} placeholder={`Enter sub ${kind}`} onChange={(v) => editText(id, v, { sub: true })} onKeyDown={(e) => e.stopPropagation()} onFocus={focus} />}
        {marked.length > 0 && <div className="txt-marked">{marked.join("  ")}</div>}
      </div>
      <div className="txt-capactions">
        <button type="button" title="Add" onClick={() => { const r = insertCaptionAfter(project(), id); if (r.segmentId) commit(r.project, "Add caption", null, { select: [r.segmentId] }); }}><TextIcon name="plus" size={16} /></button>
        <button type="button" title="Delete" onClick={() => onDelete(caption)}><TextIcon name="trash" size={16} /></button>
      </div>
    </div>
  );
}

function FindReplace({ onClose }) {
  const value = useEditor((s) => s.project);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [at, setAt] = useState(0);
  const matches = useMemo(() => findMatches(value, query, { matchCase }), [value, query, matchCase]);
  const current = matches.length ? ((at % matches.length) + matches.length) % matches.length : 0;
  const show = (i) => {
    if (!matches.length) return;
    const index = ((i % matches.length) + matches.length) % matches.length;
    setAt(index);
    const caption = listCaptions(value).find((c) => c.segment.id === matches[index].segmentId);
    if (caption) goto(caption);
  };
  const replace = (only) => {
    const result = replaceInCaptions(project(), query, replacement, { matchCase, only });
    if (!result.count) return;
    commit(result.project, "Replace in captions");
    if (!only) useEditor.getState().showToast(`Replaced ${result.count}.`);
  };
  return (
    <div className="txt-find">
      <div className="txt-findrow">
        <input autoFocus placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") show(e.shiftKey ? current - 1 : current + 1); if (e.key === "Escape") onClose(); }} />
        <span className="txt-muted">{matches.length ? current + 1 : 0}/{matches.length}</span>
        <button type="button" className="txt-icon" title="Previous" onClick={() => show(current - 1)}><TextIcon name="up" /></button>
        <button type="button" className="txt-icon" title="Next" onClick={() => show(current + 1)}><TextIcon name="down" /></button>
        <button type="button" className="txt-icon" title="Close" onClick={onClose}><TextIcon name="close" size={12} /></button>
      </div>
      <div className="txt-findrow">
        <input placeholder="Replace with" value={replacement} onChange={(e) => setReplacement(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <button type="button" className="txt-btn" disabled={!matches.length} onClick={() => replace(matches[current])}>Replace</button>
        <button type="button" className="txt-btn" disabled={!matches.length} onClick={() => replace(null)}>All</button>
      </div>
      <Checkbox checked={matchCase} onChange={setMatchCase} label="Match case" />
    </div>
  );
}

const FILLER_TABS = [["all", "All"], ["pause", "Pauses"], ["repeat", "Repeats"], ["filler", "Filler words"]];

function FillerView({ onDone }) {
  const value = useEditor((s) => s.project);
  const [tab, setTab] = useState("all");
  const [minPause, setMinPause] = useState(MIN_PAUSE / US);
  const [off, setOff] = useState(() => new Set());
  const language = useMemo(() => listCaptions(value).find((c) => c.material.language)?.material.language || null, [value]);
  const items = useMemo(() => detectFillers(value, { language, minPause: minPause * US }), [value, language, minPause]);
  const shown = items.filter((i) => tab === "all" || i.type === tab);
  const chosen = shown.filter((i) => !off.has(i.id));
  const timed = listCaptions(value).some((c) => c.segment.words?.length);
  const apply = () => {
    const next = removeFillers(project(), chosen);
    // `base` is the result itself, so linked text is not shifted a second time.
    commit(next, "Remove filler words", null, { base: next });
    useEditor.getState().showToast(`Removed ${chosen.length} from the timeline.`);
    setOff(new Set());
  };
  return (
    <div className="txt-fillers">
      <div className="txt-fillertabs">
        {FILLER_TABS.map(([id, label]) => <button key={id} type="button" className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label} {items.filter((i) => id === "all" || i.type === id).length}</button>)}
      </div>
      <div className="txt-fillerpause">
        <span>Minimum pause duration</span>
        <ValueBox label="Minimum pause duration" value={minPause} min={0.2} max={10} step={0.1} suffix="s" onChange={setMinPause} />
      </div>
      <div className="txt-caplist">
        {shown.map((item) => (
          <div key={item.id} className="txt-fillerrow">
            <Checkbox checked={!off.has(item.id)} onChange={(on) => { const next = new Set(off); if (on) next.delete(item.id); else next.add(item.id); setOff(next); }} />
            <button type="button" onClick={() => useEditor.getState().setTime(item.start)}>
              <span className="time">{formatTimecode(item.start, 30)}</span>
              <span>{item.type === "pause" ? `Pause ${item.text}` : item.text}</span>
            </button>
          </div>
        ))}
        {!shown.length && <div className="txt-empty">{timed ? "Nothing to remove." : "Generate captions from speech first: removing words needs their timings."}</div>}
      </div>
      <div className="txt-findrow end">
        <button type="button" className="txt-btn" onClick={onDone}>Cancel</button>
        <button type="button" className="txt-btn primary" disabled={!chosen.length} onClick={apply}>Delete ({chosen.length})</button>
      </div>
    </div>
  );
}

// Shift every caption (or the selected ones) in time, and export.
function Tools({ captions }) {
  const selection = useEditor((s) => s.selection);
  const [seconds, setSeconds] = useState(0.1);
  const chosen = captions.filter((c) => selection.includes(c.segment.id)).map((c) => c.segment.id);
  const [onlySelected, setOnlySelected] = useState(false);
  const shift = (direction) => commit(shiftCaptions(project(), onlySelected && chosen.length ? chosen : null, direction * seconds * US), "Shift captions");
  return (
    <div className="txt-tools">
      <div className="txt-findrow">
        <span>Shift times</span>
        <ValueBox label="Shift seconds" value={seconds} min={0.01} max={3600} step={0.1} suffix="s" onChange={setSeconds} />
        <button type="button" className="txt-btn" onClick={() => shift(-1)}>Earlier</button>
        <button type="button" className="txt-btn" onClick={() => shift(1)}>Later</button>
      </div>
      <Checkbox checked={onlySelected} onChange={setOnlySelected} label="Selected captions only" />
      <ExportCaptions />
    </div>
  );
}
