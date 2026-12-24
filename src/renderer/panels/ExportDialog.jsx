import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { Icon } from "../components/Icon.jsx";
import { projectDuration, US } from "../../engine/project.js";

const RESOLUTIONS = [["480p", 480], ["720p", 720], ["1080p", 1080], ["2K", 1440], ["4K", 2160]];
const CODECS = [["h264", "H.264", "mp4"], ["hevc", "HEVC", "mp4"], ["prores422", "Apple ProRes 422", "mov"], ["prores4444", "Apple ProRes 4444", "mov"], ["vp9", "VP9", "webm"]];

export function ExportDialog({ project }) {
  const close = () => useEditor.setState({ exportOpen: false });
  const [name, setName] = useState(project.name);
  const [path, setPath] = useState("");
  const [video, setVideo] = useState(true);
  const [res, setRes] = useState(1080);
  const [fps, setFps] = useState(project.fps || 30);
  const [codec, setCodec] = useState("h264");
  const [bitrate, setBitrate] = useState("recommended");
  const [customKbps, setCustomKbps] = useState(12000);
  const [audio, setAudio] = useState(true);
  const [audioFormat, setAudioFormat] = useState("mp3");
  const [gif, setGif] = useState(false);
  const [job, setJob] = useState(null);
  const [progress, setProgress] = useState(null);
  const cover = typeof window.__openeditSnapshot === "function" ? window.__openeditSnapshot() : null;

  useEffect(() => bridge.export.onProgress?.((p) => {
    if (!job || p.jobId === job.jobId) setProgress(p);
  }), [job]);

  // Output size: the short side is `res`, keeping the project's aspect ratio.
  const size = () => {
    const { width, height } = project.canvas;
    const shortSide = Math.min(width, height);
    const k = res / shortSide;
    const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
    return [even(width), even(height)];
  };

  const start = async () => {
    const [width, height] = size();
    const format = gif ? "gif" : video ? CODECS.find((c) => c[0] === codec)[2] : audioFormat;
    let out = path;
    if (!out && bridge.export.choosePath) out = await bridge.export.choosePath({ format, name });
    if (!out) return;
    setPath(out);
    try {
      const result = await bridge.export.start({
        project, path: out, width, height, fps: Number(fps), codec: gif ? "gif" : codec, format,
        // H.264 / HEVC follow the bitrate ladder; other codecs keep their quality modes.
        bitrate: bitrate === "custom" ? { mode: "custom", kbps: customKbps } : codec === "h264" || codec === "hevc" ? { mode: "custom", kbps: bitrateKbps(bitrate, res, Number(fps), codec) } : bitrate,
        audioOnly: !video && !gif, includeAudio: audio && !gif, range: { start: 0, end: projectDuration(project) },
      });
      setJob(result);
      setProgress({ frame: 0, frames: result.frames });
    } catch (error) {
      setProgress({ error: error.message });
    }
  };

  const pct = progress?.frames ? Math.round((progress.frame / progress.frames) * 100) : progress?.done ? 100 : 0;
  const [w, h] = size();
  const seconds = projectDuration(project) / US;
  const estimateMb = video ? (((bitrate === "custom" ? customKbps : bitrateKbps(bitrate, res, Number(fps), codec)) * seconds) / 8 / 1000).toFixed(0) : ((192 * seconds) / 8 / 1000).toFixed(1);

  return (
    <div className="modal-bg" onClick={() => !job && close()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">Export<button className="iconbtn" onClick={close}><Icon name="close" /></button></div>
        <div className="modal-b">
          {!job ? (
            <div className="export-grid">
              <div>
                <div className="cover-prev">{cover && <img src={cover} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />}</div>
                <div style={{ color: "var(--text-3)", marginTop: 10 }}>{w} × {h} · {seconds.toFixed(1)} s · about {estimateMb} MB</div>
              </div>
              <div>
                <div className="field"><label>Name</label><input type="text" value={name} onChange={(e) => setName(e.target.value)} /></div>
                <div className="field"><label>Export to</label>
                  <button className="btn" onClick={async () => setPath((await bridge.export.choosePath?.({ format: gif ? "gif" : video ? CODECS.find((c) => c[0] === codec)[2] : audioFormat, name })) || path)}>{path ? path.split("/").slice(-2).join("/") : "Choose…"}</button>
                </div>
                <div className="group-h" style={{ marginTop: 14 }}><span>Video</span><button className={`toggle ${video ? "on" : ""}`} onClick={() => setVideo(!video)} /></div>
                {video && (
                  <>
                    <div className="field"><label>Resolution</label><select value={res} onChange={(e) => setRes(Number(e.target.value))}>{RESOLUTIONS.map(([l, v]) => <option key={v} value={v}>{l}</option>)}</select></div>
                    <div className="field"><label>Bit rate</label><select value={bitrate} onChange={(e) => setBitrate(e.target.value)}><option value="low">Lower</option><option value="recommended">Recommended</option><option value="high">Higher</option><option value="custom">Custom</option></select></div>
                    {bitrate === "custom" && <div className="field"><label>Kbps</label><input type="number" min={500} max={200000} step={500} value={customKbps} onChange={(e) => setCustomKbps(Math.max(500, Number(e.target.value) || 500))} /></div>}
                    <div className="field"><label>Codec</label><select value={codec} onChange={(e) => setCodec(e.target.value)}>{CODECS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                    <div className="field"><label>Format</label><span>{CODECS.find((c) => c[0] === codec)[2]}</span></div>
                    <div className="field"><label>Frame rate</label><select value={fps} onChange={(e) => setFps(Number(e.target.value))}>{[24, 25, 29.97, 30, 50, 59.94, 60].map((v) => <option key={v} value={v}>{v} fps</option>)}</select></div>
                  </>
                )}
                <div className="group-h" style={{ marginTop: 14 }}><span>Audio</span><button className={`toggle ${audio ? "on" : ""}`} onClick={() => setAudio(!audio)} /></div>
                {audio && !video && <div className="field"><label>Format</label><select value={audioFormat} onChange={(e) => setAudioFormat(e.target.value)}>{["mp3", "wav", "aac", "flac"].map((f) => <option key={f}>{f}</option>)}</select></div>}
                <div className="group-h" style={{ marginTop: 14 }}><span>Export GIF</span><button className={`toggle ${gif ? "on" : ""}`} onClick={() => setGif(!gif)} /></div>
              </div>
            </div>
          ) : (
            <div style={{ padding: "20px 0" }}>
              <div style={{ marginBottom: 12 }}>{progress?.error ? `Export failed: ${progress.error}` : progress?.done ? "Export finished." : `Exporting… ${pct}%${progress?.fps ? ` · ${progress.fps.toFixed(0)} fps` : ""}`}</div>
              <div className="progress"><div style={{ width: `${pct}%` }} /></div>
              <div style={{ color: "var(--text-3)", marginTop: 10 }}>{job.path}</div>
            </div>
          )}
        </div>
        <div className="modal-f">
          {!job && <><button className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!bridge.isNative} onClick={start}>Export</button></>}
          {job && !progress?.done && !progress?.error && <button className="btn" onClick={() => bridge.export.cancel(job.jobId)}>Cancel</button>}
          {job && (progress?.done || progress?.error) && (
            <>
              {progress?.done && <button className="btn" onClick={() => bridge.app?.reveal?.(job.path)}>Show in Finder</button>}
              <button className="btn primary" onClick={close}>Done</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Lower / Recommended / Higher in Mbps by height, codec and frame-rate band
// (24/25, 29.97/30, 50, 59.94/60), the same ladder the reference editor uses.
const BITRATES = {
  480: { h264: [[1.2, 2, 4], [1.6, 3, 6], [2.8, 4, 8], [3.2, 5, 9]], hevc: [[1.2, 1.6, 4], [1.6, 2.4, 6], [2.8, 3.2, 8], [3.2, 4, 9]] },
  720: { h264: [[4, 9, 12], [4.8, 9, 12], [6.4, 12, 15], [8, 14, 16]], hevc: [[4, 7.2, 12], [4.8, 7.2, 12], [6.4, 9.6, 15], [8, 11.2, 16]] },
  1080: { h264: [[6.4, 11, 12], [8, 12, 15], [9.6, 16, 20], [11.2, 19, 22]], hevc: [[6.4, 8.8, 12], [8, 9.6, 15], [9.6, 12.8, 20], [11.2, 15.2, 22]] },
  1440: { h264: [[10.4, 18, 23], [12, 18, 25], [14.4, 25, 32], [16.8, 29, 35]], hevc: [[10.4, 14.4, 23], [12, 14.4, 25], [14.4, 20, 32], [16.8, 23.2, 35]] },
  2160: { h264: [[14.4, 24, 28], [20, 26, 35], [36, 48, 55], [40, 50, 60]], hevc: [[14.4, 19.2, 28], [20, 20.8, 35], [36, 38.4, 55], [40, 40, 60]] },
};

export function bitrateKbps(mode, res, fps, codec = "h264") {
  if (typeof mode === "number") return mode;
  const row = BITRATES[res] || BITRATES[1080];
  const table = row[codec === "hevc" ? "hevc" : "h264"];
  const band = fps <= 25 ? 0 : fps <= 30 ? 1 : fps <= 50 ? 2 : 3;
  const i = mode === "low" ? 0 : mode === "high" ? 2 : 1;
  return Math.round(table[band][i] * 1000);
}
