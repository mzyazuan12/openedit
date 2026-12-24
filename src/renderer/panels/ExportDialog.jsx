// The export window: cover preview on the left, the Video, Audio, GIF and
// Captions groups on the right, then the exporting and finished pages.
//
// Opened with useEditor `exportOpen: true`, or `exportOpen: { batch: ids }`
// to write each listed clip as its own file.

import { useEffect, useMemo, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { projectDuration, US } from "../../engine/project.js";
import { compoundPath, rootProject } from "../../engine/ops.js";
import { Combo } from "../export-ui/Combo.jsx";
import { useExportQueue, overallProgress } from "../export-ui/queue.js";
import { renderStill } from "../export-ui/still.js";
import { useModalKeys } from "../export-ui/useModalKeys.js";
import {
  AUDIO_FORMATS, BITRATE_MODES, CAPTION_FORMATS, CODECS, FRAME_RATES, GIF_MAX_SECONDS, GIF_RESOLUTIONS, RATE_CONTROLS,
  bitrateKbps, buildBatchTasks, buildTasks, captionCues, codecById, estimateBytes, exportRange, fileName, formatClock,
  formatSize, hasRateControl, isProRes, outputSize, resolutionsFor, usesBitrate,
} from "../export-ui/options.js";
import "../export-ui/export.css";

export { bitrateKbps };

const STORE_KEY = "openedit.export";
const DEFAULTS = {
  video: true, audio: false, gif: false, captions: false,
  res: 1080, bitrate: "recommended", customKbps: 12000, rateControl: "vbr", codec: "h264", format: "mp4",
  audioFormat: "mp3", gifRes: 320, captionFormat: "srt", addCover: true, folder: "",
};

function remembered() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE_KEY) || "{}") };
  } catch {
    return { ...DEFAULTS };
  }
}

export function ExportDialog({ project: open_ }) {
  // With a compound clip open, the whole timeline is still what gets exported.
  const inCompound = compoundPath(open_).length > 0;
  const project = useMemo(() => rootProject(open_), [open_]);
  const exportOpen = useEditor((s) => s.exportOpen);
  const marked = useEditor((s) => (inCompound ? null : s.range));
  const status = useExportQueue((s) => s.status);
  const batch = typeof exportOpen === "object" && exportOpen?.batch?.length ? exportOpen.batch : null;

  const [settings, setSettings] = useState(() => ({ ...remembered(), fps: project.fps || 30 }));
  const [title, setTitle] = useState(() => fileName(project.name));
  const [open, setOpen] = useState(() => ({ video: true, audio: false, gif: false, captions: false }));
  const [disk, setDisk] = useState(null); // { exists, free }
  const set = (patch) => setSettings((s) => ({ ...s, ...patch }));

  const close = () => {
    const queue = useExportQueue.getState();
    if (queue.status === "running") useEditor.getState().showToast("Your export will continue in the background.");
    else queue.reset();
    useEditor.setState({ exportOpen: false });
  };
  useModalKeys(close);

  // A finished export from an earlier visit is not shown again.
  useEffect(() => {
    useExportQueue.getState().reset();
  }, []);

  useEffect(() => {
    const { fps, ...keep } = settings;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(keep));
    } catch {
      // Private storage full or blocked: the window just opens with defaults.
    }
  }, [settings]);

  useEffect(() => {
    if (!settings.folder) bridge.app?.paths?.().then((p) => setSettings((s) => (s.folder ? s : { ...s, folder: p.videos })));
  }, [settings.folder]);

  useEffect(() => {
    let live = true;
    if (settings.folder) bridge.xport?.folderInfo?.(settings.folder).then((info) => live && setDisk(info));
    return () => {
      live = false;
    };
  }, [settings.folder]);

  const duration = projectDuration(project);
  const range = batch ? { start: 0, end: duration, partial: false } : exportRange(marked, duration);
  const clips = useMemo(() => {
    if (!batch) return [];
    return project.tracks.flatMap((t) => t.segments).filter((s) => batch.includes(s.id) && ["video", "image", "audio"].includes(project.materials[s.materialId]?.kind));
  }, [project, exportOpen]);
  const seconds = batch ? clips.reduce((n, s) => n + s.duration, 0) / US : (range.end - range.start) / US;
  const hasCaptions = !batch && captionCues(project, range).length > 0;
  const gifTooLong = seconds > GIF_MAX_SECONDS;
  const active = {
    ...settings,
    gif: settings.gif && !gifTooLong && !batch,
    captions: settings.captions && hasCaptions,
  };
  const bytes = estimateBytes(active, project.canvas, seconds);
  const short = disk?.free != null && disk.free < bytes * 1.2;
  const nothing = !(active.video || active.audio || active.gif || active.captions) || seconds <= 0;
  const entry = codecById(settings.codec);
  const format = entry.formats.includes(settings.format) ? settings.format : entry.formats[0];
  const [width, height] = outputSize(project.canvas, settings.res);
  const mac = bridge.app?.platform ? bridge.app.platform === "darwin" : true;

  const chooseFolder = async () => {
    if (bridge.xport?.chooseFolder) {
      const folder = await bridge.xport.chooseFolder({ defaultPath: settings.folder });
      if (folder) set({ folder });
      return;
    }
    // Without the folder chooser, a save dialog names both folder and title.
    const kind = active.video ? format : settings.audioFormat;
    const file = await bridge.export.choosePath?.({ format: kind, name: title });
    if (!file) return;
    const slash = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
    set({ folder: file.slice(0, slash) });
    setTitle(fileName(file.slice(slash + 1).replace(/\.[^.]+$/, "")));
  };

  const start = () => {
    const args = { settings: active, project, folder: settings.folder, title };
    const tasks = batch ? buildBatchTasks({ ...args, segmentIds: batch }) : buildTasks({ ...args, range });
    useExportQueue.getState().start(tasks, {
      title: fileName(title),
      seconds,
      bytes,
      fps: Number(settings.fps),
      resolution: active.video ? `${width} × ${height}` : null,
      format: [active.video && `${entry.label} / ${format.toUpperCase()}`, active.audio && settings.audioFormat.toUpperCase(), active.gif && "GIF", active.captions && settings.captionFormat.toUpperCase()].filter(Boolean).join(", "),
      batch: Boolean(batch),
    });
  };

  const pickCodec = (codec) => {
    const next = codecById(codec);
    const res = !isProRes(codec) && settings.res > 2160 ? 2160 : settings.res;
    set({ codec, res, format: next.formats.includes(settings.format) ? settings.format : next.formats[0] });
  };

  const group = (id, label, body, { disabled = false, why } = {}) => (
    <div>
      <div className="xp-gh" title={disabled ? why : undefined}>
        <Check on={active[id]} disabled={disabled} label={`Export ${label}`} onChange={(on) => { set({ [id]: on }); setOpen((o) => ({ ...o, [id]: on })); }} />
        <button className="xp-gt" onClick={() => setOpen((o) => ({ ...o, [id]: !o[id] }))}>{label}</button>
        <button className={`xp-chev ${open[id] ? "" : "shut"}`} title={open[id] ? "Collapse" : "Expand"} onClick={() => setOpen((o) => ({ ...o, [id]: !o[id] }))}><Chevron /></button>
      </div>
      {open[id] && <div className={`xp-gb ${active[id] ? "" : "off"}`}>{body}</div>}
    </div>
  );

  const running = status === "running";
  const finished = status === "done" || status === "failed";

  return (
    <div className="xp-bg" onKeyDown={(e) => e.stopPropagation()}>
      <div className="xp-win" role="dialog" aria-label="Export">
        <div className="xp-title">Export<button className="xp-x" title="Close" onClick={close}><CloseIcon /></button></div>
        <div className="xp-body">
          <Preview project={project} batch={batch ? clips.length : 0} locked={running || finished} addCover={settings.addCover} onAddCover={(addCover) => set({ addCover })} />

          {!running && !finished && (
            <div className="xp-right">
              <div className="xp-row">
                <label>Title</label>
                <input className="xp-field" value={title} maxLength={50} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div className="xp-row">
                <label>Export to</label>
                <div className={`xp-path ${short ? "short" : ""}`} title={settings.folder}>{"\u200e"}{settings.folder || "Choose a folder"}</div>
                <button className="xp-folder" title="Select exporting path" onClick={chooseFolder}><FolderIcon /></button>
              </div>
              {disk && !disk.exists && <div className="xp-warn">*Check the export location.</div>}
              <div className="xp-sep" />

              {group("video", "Video", (
                <>
                  <div className="xp-row">
                    <label>Resolution</label>
                    <Combo label="Resolution" fill visible={10} value={settings.res} onChange={(res) => set({ res })} options={resolutionsFor(settings.codec).map(([l, v]) => [v, l])} />
                  </div>
                  {usesBitrate(settings.codec) && (
                    <div className="xp-row">
                      <label>Bit rate</label>
                      <Combo label="Bit rate" width={156} value={settings.bitrate} options={BITRATE_MODES}
                        onChange={(bitrate) => set({ bitrate, ...(bitrate === "custom" ? { customKbps: bitrateKbps("recommended", settings.res, Number(settings.fps), entry.codec) } : {}) })} />
                    </div>
                  )}
                  {usesBitrate(settings.codec) && settings.bitrate === "custom" && (
                    <>
                      <div className="xp-row" title="Bit rate determines the quality of images: the higher it is, the sharper the picture and the larger the file.">
                        <label />
                        <KbpsInput value={settings.customKbps} onChange={(customKbps) => set({ customKbps })} />
                        <span>Kbps</span>
                      </div>
                      {hasRateControl(settings.codec) && (
                        <div className="xp-row">
                          <label>Rate control</label>
                          <Combo label="Rate control" width={156} value={settings.rateControl} options={RATE_CONTROLS} onChange={(rateControl) => set({ rateControl })} />
                        </div>
                      )}
                    </>
                  )}
                  <div className="xp-row">
                    <label>Codec</label>
                    <Combo label="Codec" width={156} visible={6} value={settings.codec} onChange={pickCodec} options={CODECS.filter((c) => mac || !c.mac).map((c) => [c.id, c.label])} />
                  </div>
                  <div className="xp-row">
                    <label>Format</label>
                    <Combo label="Format" width={156} value={format} onChange={(f) => set({ format: f })} options={entry.formats.map((f) => [f, f])} />
                  </div>
                  <div className="xp-row">
                    <label>Frame rate</label>
                    <Combo label="Frame rate" width={156} visible={7} value={Number(settings.fps)} onChange={(fps) => set({ fps })}
                      options={[...new Set([...FRAME_RATES, project.fps || 30])].sort((a, b) => a - b).map((v) => [v, `${v}fps`])} />
                  </div>
                  {Number(settings.fps) !== (project.fps || 30) && <div className="xp-note warn" style={{ margin: "-10px 0 16px 80px" }}>Different from the project frame rate.</div>}
                  <div className="xp-row">
                    <label>Color space</label>
                    <span className="xp-ro">Rec. 709 SDR</span>
                  </div>
                </>
              ))}
              <div className="xp-sep" />

              {group("audio", "Audio", (
                <div className="xp-row">
                  <label>Format</label>
                  <Combo label="Audio format" width={156} value={settings.audioFormat} onChange={(audioFormat) => set({ audioFormat })} options={AUDIO_FORMATS} />
                </div>
              ))}
              {!batch && (
                <>
                  <div className="xp-sep" />
                  {group("gif", "Export GIF", (
                    <div className="xp-row">
                      <label>Resolution</label>
                      <Combo label="GIF resolution" width={156} value={settings.gifRes} onChange={(gifRes) => set({ gifRes })} options={GIF_RESOLUTIONS.map(([l, v]) => [v, l])} />
                    </div>
                  ), { disabled: gifTooLong, why: "Can't export. The video is too long." })}
                  <div className="xp-sep" />
                  {group("captions", "Captions", (
                    <>
                      <div className="xp-row">
                        <label>Format</label>
                        <Combo label="Caption format" width={156} value={settings.captionFormat} onChange={(captionFormat) => set({ captionFormat })} options={CAPTION_FORMATS} />
                      </div>
                      <div className="xp-note" style={{ marginTop: -10 }}>Character encoding: Unicode / UTF-8</div>
                    </>
                  ), { disabled: !hasCaptions, why: "There are no captions on the timeline." })}
                </>
              )}
            </div>
          )}
          {(running || finished) && <div className="xp-mid">{running ? <ExportingCard /> : <FinishedCard />}</div>}
        </div>

        {!running && !finished && (
          <div className="xp-bottom">
            <div className="xp-info">
              {short ? (
                <><span className="xp-dot">!</span>The computer doesn't have enough space</>
              ) : (
                <><FilmIcon />Duration: {formatClock(seconds * US)}{range.partial ? " (selected range)" : ""}<span className="xp-gap" />Size: {formatSize(bytes)} (estimated)</>
              )}
            </div>
            <button className="xp-btn" onClick={close}>Cancel</button>
            <button className="xp-btn primary" disabled={nothing || !settings.folder || !bridge.isNative} onClick={start}>Export</button>
          </div>
        )}
        {running && <RunningBar onClose={close} />}
        {finished && <FinishedBar onClose={close} />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- preview

function Preview({ project, batch, locked, addCover, onAddCover }) {
  const time = useEditor((s) => s.time);
  const [picture, setPicture] = useState(null);
  const cover = project.cover;

  useEffect(() => {
    if (batch) return undefined;
    let live = true;
    const image = cover?.image || cover?.path;
    if (image) {
      setPicture(/^(data:|blob:|oe-media:)/.test(image) ? image : bridge.media.fileUrl(image));
      return undefined;
    }
    const scale = Math.min(640 / project.canvas.width, 640 / project.canvas.height, 1);
    renderStill(project, cover?.time ?? time, project.canvas.width * scale, project.canvas.height * scale)
      .then((canvas) => live && setPicture(canvas.toDataURL("image/jpeg", 0.85)))
      .catch(() => live && setPicture(null));
    return () => {
      live = false;
    };
  }, [project, batch]);

  const editCover = () => useEditor.setState({ dialogs: { cover: true } });

  return (
    <div className="xp-left">
      <div className="xp-cover">
        {batch ? (
          <div className="xp-batch"><FilmIcon size={32} /><span className="xp-count">{batch}</span></div>
        ) : (
          <>
            {picture && <img src={picture} alt="" />}
            {!locked && <button className="xp-chip" onClick={editCover}><PenIcon />Edit cover</button>}
            {!locked && cover && (
              <div className="xp-cbtns">
                <button title="Edit cover" onClick={editCover}><PenIcon size={12} /></button>
                <button title="Delete cover" onClick={() => { const s = useEditor.getState(); s.commit({ ...s.project, cover: null }, { label: "Delete cover" }); }}><CloseIcon size={10} /></button>
              </div>
            )}
          </>
        )}
      </div>
      {!batch && cover && !locked && (
        <label className="xp-checklabel xp-addcover">
          <Check on={addCover} label="Add cover to video" onChange={onAddCover} />
          Add cover to video
        </label>
      )}
    </div>
  );
}

// ------------------------------------------------------------ exporting pages

function ExportingCard() {
  const info = useExportQueue((s) => s.info) || {};
  const index = useExportQueue((s) => s.index);
  const tasks = useExportQueue((s) => s.tasks);
  return (
    <div className="xp-card">
      <h3>Exporting...</h3>
      <dl className="xp-kv">
        <dt>Title</dt><dd>{info.title}</dd>
        <dt>Duration</dt><dd>{formatClock((info.seconds || 0) * US)}</dd>
        <dt>Size</dt><dd>{formatSize(info.bytes || 0)} (estimated)</dd>
        {info.resolution && <><dt>Resolution</dt><dd>{info.resolution}</dd></>}
        <dt>Format</dt><dd>{info.format}</dd>
        {tasks.length > 1 && <><dt>File</dt><dd>{index + 1} of {tasks.length}: {tasks[index]?.label}</dd></>}
      </dl>
    </div>
  );
}

function RunningBar({ onClose }) {
  const state = useExportQueue();
  const percent = overallProgress(state) * 100;
  const rendered = ((state.progress?.frame || 0) / (state.tasks[state.index]?.options?.fps || state.info?.fps || 30)) * US;
  const home = () => {
    onClose();
    useEditor.getState().closeProject();
  };
  return (
    <div className="xp-running">
      <div className="xp-pct">
        {percent.toFixed(1)}%<i />{formatClock(rendered)}
        {state.progress?.fps > 0 && <><i />{Math.round(state.progress.fps)} fps</>}
      </div>
      <div className="xp-bar"><div style={{ width: `${percent}%` }} /></div>
      <div className="xp-runbtns">
        <button className="xp-btn h24" onClick={() => state.cancel()}>Cancel</button>
        <button className="xp-btn h24" title="Your export will continue in the background, so you can edit other projects." onClick={home}>Back to home</button>
      </div>
    </div>
  );
}

const DONE_TEXT = { video: "Video exported", audio: "Audio exported", gif: "GIF exported", captions: "Captions exported" };

function FinishedCard() {
  const { status, outputs, error, info } = useExportQueue();
  const kinds = [...new Set(outputs.map((o) => o.kind))];
  return (
    <div className="xp-card done">
      {status === "done" ? (
        <>
          <h3>{info?.batch ? "Clips exported" : kinds.length === 1 ? DONE_TEXT[kinds[0]] : "Export finished"}</h3>
          {info?.batch && <div className="xp-fail">Open the folder to view them.</div>}
        </>
      ) : (
        <>
          <h3>Couldn't export. Try again.</h3>
          <div className="xp-fail">{error}</div>
        </>
      )}
      {outputs.map((o) => <div className="xp-fail" key={o.path}>{o.path}</div>)}
    </div>
  );
}

function FinishedBar({ onClose }) {
  const outputs = useExportQueue((s) => s.outputs);
  return (
    <div className="xp-bottom">
      <div className="xp-info">
        {outputs.length > 0 && <button className="xp-btn h22" onClick={() => bridge.app?.reveal?.(outputs[0].path)}>Open folder</button>}
      </div>
      <button className="xp-btn h22" onClick={onClose}>Close</button>
    </div>
  );
}

// ------------------------------------------------------------------- controls

function Check({ on, onChange, disabled = false, label }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} title={on ? "Turn off" : "Turn on"} disabled={disabled} className={`xp-check ${on ? "on" : ""}`} onClick={(e) => { e.preventDefault(); onChange(!on); }}>
      {on && <svg width="10" height="10" viewBox="0 0 10 10"><path d="M1.8 5.2l2.2 2.2 4.2-4.8" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>}
    </button>
  );
}

function KbpsInput({ value, onChange }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    const next = Number.isFinite(n) && n > 0 ? Math.min(500000, Math.max(100, n)) : value;
    setText(String(next));
    onChange(next);
  };
  return <input className="xp-custom" aria-label="Custom bit rate in Kbps" inputMode="numeric" value={text} onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (n >= 100 && n <= 500000) onChange(Math.round(n)); }} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}

const icon = (size, children) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>{children}</svg>
);
const CloseIcon = ({ size = 14 }) => icon(size, <path d="M5 5l10 10M15 5L5 15" />);
const FolderIcon = () => icon(14, <path d="M3 5h5l2 2h7v9H3z" />);
const FilmIcon = ({ size = 20 }) => icon(size, <path d="M3 4h14v12H3zM6 4v12M14 4v12M3 8h3M3 12h3M14 8h3M14 12h3" />);
const PenIcon = ({ size = 14 }) => icon(size, <path d="M4 16l1-4 8-8 3 3-8 8zM11 6l3 3" />);
const Chevron = () => icon(14, <path d="M5 12l5-5 5 5" />);
