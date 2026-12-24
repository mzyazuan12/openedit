// Settings window: Project, Edit, Performance and General pages. Changes are
// kept in a draft until Save.
import { useEffect, useState } from "react";
import { bridge } from "../bridge.js";
import { useEditor } from "../store.js";
import { Modal, Button, Confirm } from "../home/ui.jsx";
import { HomeIcon } from "../home/icons.jsx";
import { formatSize } from "../home/listing.js";
import { useSettings } from "./settingsStore.js";
import { forgetProxies } from "./effects.js";
import { KEYMAPS } from "./keymap.js";
import { CACHE_DAY_OPTIONS, AUTOSAVE_OPTIONS, FPS_OPTIONS, LOUDNESS_OPTIONS, OPTIMIZATION_OPTIONS, normalizeSettings } from "./defaults.js";
import "./settings.css";

const TABS = ["Project", "Edit", "Performance", "General"];

export function SettingsDialog({ onClose, tab: initialTab = "Project" }) {
  const saved = useSettings((s) => s.values);
  const [draft, setDraft] = useState(saved);
  const [tab, setTab] = useState(initialTab);
  const [paths, setPaths] = useState(null);
  const [cache, setCache] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const native = bridge.settings || null;

  useEffect(() => {
    useSettings.getState().load().then(setDraft);
    native?.paths().then(setPaths).catch(() => {});
    native?.cacheInfo().then(setCache).catch(() => {});
  }, []);

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const save = async () => {
    try {
      await useSettings.getState().save(normalizeSettings(draft));
      onClose();
    } catch (error) {
      useEditor.getState().showToast(`Could not save settings: ${error.message}`);
    }
  };
  const chooseFolder = async (key) => {
    const dir = await native.chooseFolder(draft[key] || (key === "projectsRoot" ? paths?.projectsRoot : ""));
    if (dir) set({ [key]: dir });
  };
  const askClear = (kind) => setConfirm({
    title: kind === "proxy" ? "Remove proxy files?" : "Clear cache files?",
    message: kind === "proxy" ? "They are made again when needed." : "It doesn't affect the use of history projects. Thumbnails and waveforms are made again when needed.",
    ok: kind === "proxy" ? "Confirm" : "OK",
    onOk: async () => {
      if (kind === "proxy") forgetProxies();
      setCache(await native.clearCache(kind));
    },
  });

  return (
    <>
      <Modal title="Settings" width={512} onClose={confirm ? undefined : onClose}>
        <div className="st-body">
          <div className="st-tabs" role="tablist">
            {TABS.map((name) => (
              <button key={name} role="tab" aria-selected={tab === name} className={tab === name ? "on" : ""} onClick={() => setTab(name)}>{name}</button>
            ))}
          </div>

          <div className={`st-page ${tab === "General" ? "bare" : ""} ${tab === "Project" ? "tight" : ""}`}>
            {tab === "Project" && (
              <>
                {native && (
                  <>
                    <Row label="Save to">
                      <PathField value={draft.projectsRoot || paths?.defaultProjectsRoot || paths?.projectsRoot} onPick={() => chooseFolder("projectsRoot")} onReset={draft.projectsRoot ? () => set({ projectsRoot: "" }) : null} />
                      {draft.projectsRoot !== saved.projectsRoot && <Hint>Takes effect after restarting Openedit. Existing projects stay where they are.</Hint>}
                    </Row>
                    <Row label="Media cache" help="Media cache files are stored here. Path changes take effect after restarting Openedit.">
                      <PathField value={draft.cacheDir ? `${draft.cacheDir}/Openedit Cache` : paths?.cacheDir} onPick={() => chooseFolder("cacheDir")} onReset={draft.cacheDir ? () => set({ cacheDir: "" }) : null} />
                    </Row>
                    <Row label="Cache">
                      <Radio on={!draft.cacheAutoDelete} onClick={() => set({ cacheAutoDelete: false })}>Don't delete cache files</Radio>
                      <div className="st-inline">
                        <Radio on={draft.cacheAutoDelete} onClick={() => set({ cacheAutoDelete: true })}>Auto delete cache</Radio>
                        <Select width={54} value={draft.cacheDays} disabled={!draft.cacheAutoDelete} onChange={(v) => set({ cacheDays: Number(v) })} options={CACHE_DAY_OPTIONS.map((d) => [d, d])} />
                        <span>days ago</span>
                      </div>
                    </Row>
                    <Row label="Cache size">
                      <div className="st-inline">
                        <span className="st-value">{cache ? formatSize(cache.cacheSize) : "…"}</span>
                        <button className="st-square" title="Clear cache files" onClick={() => askClear("cache")}><HomeIcon name="trash" size={14} /></button>
                      </div>
                    </Row>
                    <div className="st-divider" />
                  </>
                )}
                <Row label="Auto save">
                  <Select value={draft.autosaveSeconds} onChange={(v) => set({ autosaveSeconds: Number(v) })} options={AUTOSAVE_OPTIONS} />
                  <Hint>How long after a change the project is saved.</Hint>
                </Row>
              </>
            )}

            {tab === "Edit" && (
              <>
                <Row label="Step forward or back many">
                  <div className="st-inline">
                    <NumberField value={draft.largeStepFrames} min={1} max={100} step={1} onChange={(v) => set({ largeStepFrames: v })} />
                    <span>frames</span>
                  </div>
                </Row>
                <Row label="Adjust value many">
                  <div className="st-inline">
                    <NumberField value={draft.largeAdjustUnits} min={1} max={100} step={1} onChange={(v) => set({ largeAdjustUnits: v })} />
                    <span>units</span>
                  </div>
                </Row>
                <Row label="Image duration">
                  <div className="st-inline">
                    {draft.imageDurationUnit === "s"
                      ? <NumberField value={draft.imageDurationSeconds} min={0.1} max={100} step={0.1} onChange={(v) => set({ imageDurationSeconds: v })} />
                      : <NumberField value={draft.imageDurationFrames} min={1} max={3000} step={1} onChange={(v) => set({ imageDurationFrames: v })} />}
                    <Select width={72} value={draft.imageDurationUnit} onChange={(v) => set({ imageDurationUnit: v })} options={[["s", "s"], ["frames", "frames"]]} />
                  </div>
                </Row>
                <Row label="Target loudness">
                  <Select value={draft.targetLoudness} onChange={(v) => set({ targetLoudness: Number(v) })} options={LOUDNESS_OPTIONS} />
                </Row>
                <div className="st-divider" />
                <Row label="Frame rate">
                  <Select value={draft.defaultFps} onChange={(v) => set({ defaultFps: Number(v) })} options={FPS_OPTIONS.map((f) => [f, `${f} fps`])} />
                  <Hint>Used by new projects.</Hint>
                </Row>
                <Row label="Sound for export">
                  <Check on={draft.exportSound} onClick={() => set({ exportSound: !draft.exportSound })}>Send a notification sound when export is complete</Check>
                </Row>
                <Row label="Shortcuts">
                  <Select value={draft.keymap} onChange={(v) => set({ keymap: v })} options={KEYMAPS.map((k) => [k.id, k.name])} />
                  {draft.keymap === "fcpx" && <Hint>A select, B split tool, ⌘B split, N snapping, P main track magnet, ` linkage, S preview axis, V hide clip, ] and [ select to the right and left.</Hint>}
                </Row>
              </>
            )}

            {tab === "Performance" && (
              <>
                <Row label="Encode and decode">
                  <Check on={draft.hardwareEncode} onClick={() => set({ hardwareEncode: !draft.hardwareEncode })} help="Unselect to avoid export problems or black screens caused by drivers. Then reopen the project.">Speed up hardware encoding</Check>
                  <Check on={draft.hardwareDecode} onClick={() => set({ hardwareDecode: !draft.hardwareDecode })} help="Unselect to avoid black screens caused by drivers. Takes effect after restarting Openedit.">Speed up hardware decoding</Check>
                </Row>
                <div className="st-divider" />
                <Row label="Auto optimization" help="Lowers the preview resolution so playback stays smooth. Export is not affected.">
                  <Select value={draft.optimization} onChange={(v) => set({ optimization: v })} options={OPTIMIZATION_OPTIONS} />
                </Row>
                {native && (
                  <>
                    <div className="st-divider" />
                    <Row label="Proxy:">
                      <Check on={draft.proxyEnabled} onClick={() => set({ proxyEnabled: !draft.proxyEnabled })}>Turn it on to edit smoothly (export uses the original files)</Check>
                    </Row>
                    <Row label="Proxy location">
                      <PathField value={cache?.proxyDir} />
                    </Row>
                    <Row label="Proxy size">
                      <div className="st-inline">
                        <span className="st-value">{cache ? formatSize(cache.proxySize) : "…"}</span>
                        <button className="st-square" title="Remove proxy files" onClick={() => askClear("proxy")}><HomeIcon name="trash" size={14} /></button>
                      </div>
                    </Row>
                  </>
                )}
              </>
            )}

            {tab === "General" && (
              <section>
                <h3>Notification</h3>
                <div className="st-card">
                  <Check on={draft.notifications} onClick={() => set({ notifications: !draft.notifications })}>Allow Openedit to send you notifications when an export finishes</Check>
                </div>
              </section>
            )}
          </div>

          <div className="st-footer">
            <Button onClick={onClose}>Cancel</Button>
            <Button primary onClick={save}>Save</Button>
          </div>
        </div>
      </Modal>
      {confirm && <Confirm {...confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

function Row({ label, help, children }) {
  return (
    <div className="st-row">
      <label>{label}{help && <Help text={help} />}</label>
      <div className="st-control">{children}</div>
    </div>
  );
}

function Help({ text }) {
  return <span className="st-help" title={text}><HomeIcon name="help" size={10} /></span>;
}

function Hint({ children }) {
  return <p className="st-hint">{children}</p>;
}

function PathField({ value, onPick, onReset }) {
  return (
    <div className="st-path">
      <span title={value || ""}>{value || "…"}</span>
      {onReset && <button className="st-square" title="Use the default folder" onClick={onReset}><HomeIcon name="close" size={12} /></button>}
      {onPick && <button className="st-square" title="Choose folder" onClick={onPick}><HomeIcon name="folder" size={14} /></button>}
    </div>
  );
}

function Radio({ on, onClick, children }) {
  return (
    <button className="st-opt" role="radio" aria-checked={on} onClick={onClick}>
      <i className={`st-radio ${on ? "on" : ""}`} />{children}
    </button>
  );
}

function Check({ on, onClick, help, children }) {
  return (
    <div className="st-inline">
      <button className="st-opt" role="checkbox" aria-checked={on} onClick={onClick}>
        <i className={`st-check ${on ? "on" : ""}`}>{on && <HomeIcon name="check" size={10} stroke={2.4} />}</i>{children}
      </button>
      {help && <Help text={help} />}
    </div>
  );
}

function Select({ value, options, onChange, width, disabled }) {
  return (
    <select className="st-select" style={width ? { width, flex: "none" } : undefined} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
    </select>
  );
}

// 78 × 22 number box with up and down arrows; commits on Enter or blur.
function NumberField({ value, min, max, step, onChange }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const clamp = (n) => Math.round(Math.min(max, Math.max(min, n)) * 10) / 10;
  const commit = () => {
    const n = Number(text);
    if (text.trim() && Number.isFinite(n)) onChange(clamp(n));
    setText(String(Number.isFinite(n) && text.trim() ? clamp(n) : value));
  };
  return (
    <span className="st-number">
      <input
        value={text}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(clamp(value + (e.key === "ArrowUp" ? step : -step)));
          }
        }}
      />
      <span className="st-arrows">
        <button tabIndex={-1} aria-label="Increase" onClick={() => onChange(clamp(value + step))}>▴</button>
        <button tabIndex={-1} aria-label="Decrease" onClick={() => onChange(clamp(value - step))}>▾</button>
      </span>
    </span>
  );
}
