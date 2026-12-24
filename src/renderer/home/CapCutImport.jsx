// Pick CapCut drafts, convert them into Openedit projects with a progress
// window, then say what could not be carried over. Drafts are only read.
import { useEffect, useRef, useState } from "react";
import { homeApi } from "./api.js";
import { HomeIcon } from "./icons.jsx";
import { Modal, Button } from "./ui.jsx";
import { formatSize, formatDuration, formatDate, middleElide } from "./listing.js";
import { getSettings } from "../settings/settingsStore.js";
import { imageDurationUs } from "../settings/defaults.js";

export function CapCutImport({ folderId, onClose, onDone }) {
  const [source, setSource] = useState(null); // { root, drafts, missing }
  const [picked, setPicked] = useState(() => new Set());
  const [progress, setProgress] = useState(null); // { done, total, name }
  const [error, setError] = useState("");
  const cancelled = useRef(false);

  const load = async (work) => {
    try {
      const result = await work();
      if (!result) return;
      setSource(result);
      setPicked(new Set(result.drafts.length === 1 ? [result.drafts[0].path] : []));
      setError(result.error || "");
    } catch (e) {
      setError(e.message);
      setSource({ drafts: [] });
    }
  };
  useEffect(() => { load(() => homeApi.capcut.list()); }, []);

  const toggle = (path) => setPicked((old) => {
    const next = new Set(old);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    return next;
  });

  const run = async () => {
    const drafts = source.drafts.filter((d) => picked.has(d.path));
    const imported = [];
    const failed = [];
    cancelled.current = false;
    for (let i = 0; i < drafts.length; i += 1) {
      if (cancelled.current) break;
      setProgress({ done: i, total: drafts.length, name: drafts[i].name });
      try {
        imported.push(await homeApi.capcut.importDraft(drafts[i].path, { folderId, imageDuration: imageDurationUs(getSettings()) }));
      } catch (e) {
        failed.push({ path: drafts[i].name, error: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") });
      }
    }
    onDone({ imported, failed });
  };

  if (progress) {
    return (
      <Modal title="Import" width={400} height={143}>
        <div className="hm-progress">
          <div className="hm-progress-label"><span>Importing {middleElide(progress.name, 30)}</span><span>{progress.done + 1}/{progress.total}</span></div>
          <div className="hm-progress-track"><i style={{ width: `${((progress.done + 0.5) / progress.total) * 100}%` }} /></div>
          <div className="hm-progress-foot"><Button onClick={() => (cancelled.current = true)}>Cancel</Button></div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Import CapCut drafts" width={512} height={440} onClose={onClose}>
      <p className="hm-import-note">Timeline, clips, text, stickers, speed, volume and transforms are converted. CapCut effects and filters are not. Your CapCut drafts are not changed.</p>
      <div className="hm-import-list">
        {!source ? (
          <div className="hm-trash-empty"><span>Searching...</span></div>
        ) : !source.drafts.length ? (
          <div className="hm-trash-empty"><HomeIcon name="folder" size={48} stroke={0.8} /><span>{error || "No CapCut drafts found. Choose a draft folder."}</span></div>
        ) : (
          source.drafts.map((d) => (
            <label key={d.path} className={`hm-trash-line ${picked.has(d.path) ? "selected" : ""}`}>
              <input type="checkbox" checked={picked.has(d.path)} onChange={() => toggle(d.path)} />
              <div className="hm-thumb">{d.cover ? <img src={d.cover} alt="" /> : <HomeIcon name="templates" />}</div>
              <span className="t-name" title={d.name}>{middleElide(d.name, 28)}</span>
              <span className="hm-grow" />
              <span className="t-size">{formatSize(d.size)}</span>
              <span className="t-moved">{formatDuration(d.duration)}</span>
              <span className="t-moved">{formatDate(d.modified)}</span>
            </label>
          ))
        )}
      </div>
      <div className="hm-import-foot">
        <Button onClick={() => load(() => homeApi.capcut.choose())}>Choose folder…</Button>
        <span className="hm-grow" />
        <Button onClick={onClose}>Cancel</Button>
        <Button primary disabled={!picked.size} onClick={run}>{picked.size > 1 ? `Import (${picked.size})` : "Import"}</Button>
      </div>
    </Modal>
  );
}

export function ImportReport({ imported = [], failed = [], onClose }) {
  return (
    <Modal title="Import" width={420} onClose={onClose}>
      <div className="hm-report">
        <h3>{imported.length ? `Imported ${imported.length} project${imported.length === 1 ? "" : "s"}` : "Nothing was imported"}</h3>
        {imported.filter((p) => p.warnings?.length).map((p) => (
          <section key={p.id}>
            <b>{p.name}</b>
            <ul>{p.warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
          </section>
        ))}
        {failed.map((f, i) => (
          <section key={i} className="failed">
            <b>{f.path.split("/").pop()}</b>
            <ul><li>{f.error}</li></ul>
          </section>
        ))}
      </div>
      <div className="hm-move-buttons"><Button primary autoFocus onClick={onClose}>OK</Button></div>
    </Modal>
  );
}
