// What the export window offers, and the pure maths behind it: output size,
// bit-rate ladder, size estimate, file names, caption cues and the list of
// jobs one press of Export produces. Covered by test/export-options.test.mjs.

import { US, segmentEnd, projectDuration } from "../../engine/project.js";
import { toSrt } from "../../engine/subtitles.js";

export const RESOLUTIONS = [["480P", 480], ["720P", 720], ["1080P", 1080], ["2K", 1440], ["4K", 2160], ["8K", 4320]];

export const CODECS = [
  { id: "h264", label: "H.264", codec: "h264", formats: ["mp4", "mov"] },
  { id: "hevc", label: "HEVC", codec: "hevc", formats: ["mp4", "mov"] },
  { id: "av1", label: "AV1", codec: "av1", formats: ["mp4"] },
  { id: "hevc-alpha", label: "HEVC (Alpha)", codec: "hevc", alpha: true, formats: ["mov"], mac: true },
  { id: "prores422", label: "Apple ProRes 422", codec: "prores422", formats: ["mov"] },
  { id: "prores422lt", label: "Apple ProRes 422 LT", codec: "prores422lt", formats: ["mov"] },
  { id: "prores422hq", label: "Apple ProRes 422 HQ", codec: "prores422hq", formats: ["mov"] },
  { id: "prores422proxy", label: "Apple ProRes 422 Proxy", codec: "prores422proxy", formats: ["mov"] },
  { id: "prores4444", label: "Apple ProRes 4444", codec: "prores4444", formats: ["mov"] },
  { id: "prores4444xq", label: "Apple ProRes 4444 XQ", codec: "prores4444xq", formats: ["mov"] },
  { id: "prores4444-alpha", label: "Apple ProRes 4444 (Alpha)", codec: "prores4444", alpha: true, formats: ["mov"] },
];

export const FRAME_RATES = [24, 25, 29.97, 30, 50, 59.94, 60];
export const BITRATE_MODES = [["low", "Lower"], ["recommended", "Recommended"], ["high", "Higher"], ["custom", "Custom"]];
export const RATE_CONTROLS = [["cbr", "CBR"], ["abr", "ABR"], ["vbr", "VBR"]];
export const AUDIO_FORMATS = [["aac", "AAC"], ["mp3", "MP3"], ["wav", "WAV"], ["flac", "FLAC"]];
export const GIF_RESOLUTIONS = [["320P", 320], ["640P", 640]];
export const CAPTION_FORMATS = [["srt", "SRT"], ["txt", "TXT"]];
export const GIF_MAX_SECONDS = 60;
const GIF_FPS = 20;

export const codecById = (id) => CODECS.find((c) => c.id === id) || CODECS[0];
export const isProRes = (id) => codecById(id).codec.startsWith("prores");
export const usesBitrate = (id) => !isProRes(id);
export const hasRateControl = (id) => id === "h264" || id === "hevc";

// 8K is offered for ProRes only.
export const resolutionsFor = (id) => RESOLUTIONS.filter(([, value]) => value < 4320 || isProRes(id));

// Lower / Recommended / Higher in Mbps by height and frame-rate band (24/25,
// 29.97/30, 50, 59.94/60).
const BITRATES = {
  480: { h264: [[1.2, 2, 4], [1.6, 3, 6], [2.8, 4, 8], [3.2, 5, 9]], hevc: [[1.2, 1.6, 4], [1.6, 2.4, 6], [2.8, 3.2, 8], [3.2, 4, 9]] },
  720: { h264: [[4, 9, 12], [4.8, 9, 12], [6.4, 12, 15], [8, 14, 16]], hevc: [[4, 7.2, 12], [4.8, 7.2, 12], [6.4, 9.6, 15], [8, 11.2, 16]] },
  1080: { h264: [[6.4, 11, 12], [8, 12, 15], [9.6, 16, 20], [11.2, 19, 22]], hevc: [[6.4, 8.8, 12], [8, 9.6, 15], [9.6, 12.8, 20], [11.2, 15.2, 22]] },
  1440: { h264: [[10.4, 18, 23], [12, 18, 25], [14.4, 25, 32], [16.8, 29, 35]], hevc: [[10.4, 14.4, 23], [12, 14.4, 25], [14.4, 20, 32], [16.8, 23.2, 35]] },
  2160: { h264: [[14.4, 24, 28], [20, 26, 35], [36, 48, 55], [40, 50, 60]], hevc: [[14.4, 19.2, 28], [20, 20.8, 35], [36, 38.4, 55], [40, 40, 60]] },
};

export function bitrateKbps(mode, res, fps, codec = "h264") {
  if (typeof mode === "number") return mode;
  const row = BITRATES[res] || BITRATES[res > 2160 ? 2160 : 1080];
  const table = row[codec === "h264" ? "h264" : "hevc"];
  const band = fps <= 25 ? 0 : fps <= 30 ? 1 : fps <= 50 ? 2 : 3;
  const i = mode === "low" ? 0 : mode === "high" ? 2 : 1;
  return Math.round(table[band][i] * 1000);
}

// Output size: the short side is `res`, keeping the project's aspect ratio,
// with even dimensions and no side past the encoder limit.
export function outputSize(canvas, res) {
  const short = Math.min(canvas.width, canvas.height);
  const long = Math.max(canvas.width, canvas.height);
  const k = Math.min(res / short, 8192 / long);
  const even = (v) => Math.max(16, Math.round((v * k) / 2) * 2);
  return [even(canvas.width), even(canvas.height)];
}

const PRORES_MBPS = { prores422proxy: 45, prores422lt: 102, prores422: 147, prores422hq: 220, prores4444: 330, prores4444xq: 500 };
const WAV_BPS = 48000 * 2 * 16;

export function videoKbps(settings, size) {
  const { codec: id, res, fps, bitrate, customKbps } = settings;
  if (isProRes(id)) return Math.round(PRORES_MBPS[codecById(id).codec] * 1000 * ((size[0] * size[1]) / (1920 * 1080)) * (fps / 30));
  if (bitrate === "custom") return customKbps;
  return bitrateKbps(bitrate, res, fps, codecById(id).codec);
}

// Bytes the chosen groups are likely to take.
export function estimateBytes(settings, canvas, seconds) {
  let bytes = 0;
  if (settings.video) bytes += ((videoKbps(settings, outputSize(canvas, settings.res)) + 192) * 1000 * seconds) / 8;
  if (settings.audio) bytes += ((settings.audioFormat === "wav" ? WAV_BPS : settings.audioFormat === "flac" ? WAV_BPS * 0.6 : 192000) * seconds) / 8;
  if (settings.gif) {
    const [w, h] = outputSize(canvas, settings.gifRes);
    bytes += w * h * 0.25 * Math.min(GIF_FPS, settings.fps) * seconds;
  }
  return Math.round(bytes);
}

export function formatSize(bytes) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

export function formatClock(us) {
  const s = Math.max(0, Math.round(us / US));
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export function fileName(title) {
  const clean = String(title || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/^\.+/, "").trim().slice(0, 50).trim();
  return clean || "Untitled";
}

export function joinPath(folder, name) {
  return `${String(folder).replace(/[\\/]+$/, "")}/${name}`;
}

// The I/O range when one is marked, else the whole timeline.
export function exportRange(range, duration) {
  const start = Math.max(0, Math.min(duration, range?.start ?? 0));
  const end = Math.max(0, Math.min(duration, range?.end ?? duration));
  return end > start ? { start, end, partial: start > 0 || end < duration } : { start: 0, end: duration, partial: false };
}

// Caption lines inside the range, timed from its start.
export function captionCues(project, range) {
  const cues = [];
  for (const track of project.tracks) {
    if (track.kind !== "text" || track.hidden) continue;
    for (const segment of track.segments) {
      const material = project.materials[segment.materialId];
      if (!material?.caption) continue;
      const start = Math.max(segment.start, range.start);
      const end = Math.min(segmentEnd(segment), range.end);
      const text = String(segment.text ?? material.text ?? "").trim();
      if (end > start && text) cues.push({ start: start - range.start, end: end - range.start, text });
    }
  }
  return cues.sort((a, b) => a.start - b.start || a.end - b.end);
}

export function captionText(cues, format) {
  return format === "txt" ? `${cues.map((c) => c.text).join("\n")}\n` : toSrt(cues);
}

// A project holding one clip alone, at time zero, for "Export selected clips".
export function clipProject(project, segmentId) {
  for (const track of project.tracks) {
    const segment = track.segments.find((s) => s.id === segmentId);
    if (!segment) continue;
    const material = project.materials[segment.materialId];
    if (!material || !["video", "image", "audio"].includes(material.kind)) return null;
    const audio = material.kind === "audio";
    const alone = { ...segment, start: 0, transition: null };
    const lane = { ...track, main: !audio, kind: audio ? "audio" : "video", hidden: false, muted: false, segments: [alone] };
    // The model always has a main track, empty under an audio-only clip.
    const tracks = audio ? [lane, { id: "main", kind: "video", main: true, muted: false, hidden: false, locked: false, segments: [] }] : [lane];
    return { project: { ...project, tracks, markers: [] }, audio };
  }
  return null;
}

// Everything one press of Export writes, in order. `settings` is the dialog
// state; `range` comes from exportRange().
export function buildTasks({ settings, project, range, folder, title }) {
  const tasks = [];
  const base = joinPath(folder, fileName(title));
  const entry = codecById(settings.codec);
  const span = { start: range.start, end: range.end };
  const fps = Number(settings.fps);

  if (settings.video) {
    const [width, height] = outputSize(project.canvas, settings.res);
    const format = entry.formats.includes(settings.format) ? settings.format : entry.formats[0];
    const bitrate = isProRes(entry.id)
      ? "recommended"
      : {
          mode: "custom",
          kbps: settings.bitrate === "custom" ? settings.customKbps : bitrateKbps(settings.bitrate, settings.res, fps, entry.codec),
          ...(settings.bitrate === "custom" && hasRateControl(entry.id) ? { rc: settings.rateControl } : {}),
        };
    const cover = settings.addCover && project.cover ? project.cover : null;
    tasks.push({
      kind: "video",
      label: "Video",
      options: { project, path: `${base}.${format}`, width, height, fps, codec: entry.codec, format, alpha: Boolean(entry.alpha), bitrate, range: span, pixels: "i420", unique: true, ...(cover ? { cover } : {}) },
    });
  }
  if (settings.audio) {
    const ext = settings.audioFormat;
    tasks.push({ kind: "audio", label: "Audio", options: { project, path: `${base}.${ext}`, format: ext, audioOnly: true, range: span, unique: true } });
  }
  if (settings.gif && (range.end - range.start) / US <= GIF_MAX_SECONDS) {
    const [width, height] = outputSize(project.canvas, settings.gifRes);
    tasks.push({ kind: "gif", label: "GIF", options: { project, path: `${base}.gif`, format: "gif", codec: "gif", width, height, fps: Math.min(GIF_FPS, fps), includeAudio: false, range: span, unique: true } });
  }
  if (settings.captions) {
    const cues = captionCues(project, range);
    if (cues.length) tasks.push({ kind: "captions", label: "Captions", path: `${base}.${settings.captionFormat}`, text: captionText(cues, settings.captionFormat) });
  }
  return tasks;
}

// One video (or audio) file per selected clip: Title_1, Title_2, …
export function buildBatchTasks({ settings, project, segmentIds, folder, title }) {
  const tasks = [];
  let n = 0;
  for (const id of segmentIds) {
    const clip = clipProject(project, id);
    if (!clip) continue;
    n += 1;
    const range = { start: 0, end: projectDuration(clip.project) };
    const only = clip.audio
      ? { ...settings, video: false, gif: false, captions: false, audio: true }
      : { ...settings, captions: false, addCover: false };
    tasks.push(...buildTasks({ settings: only, project: clip.project, range, folder, title: `${fileName(title).slice(0, 44)}_${n}` }));
  }
  return tasks;
}
