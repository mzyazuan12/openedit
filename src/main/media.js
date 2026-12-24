"use strict";
// Media services: import dialog, probe, thumbnails, waveform peaks, proxies.
// createMedia() takes its Electron dependencies (dialog, window, event sink)
// as arguments so it runs under plain node in tests.

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { ffmpegPath, run, limit, dedupe, processError } = require("./bins");
const { probeFile, needsProxy, US } = require("./probe");
const { PeakAccumulator, decodeRate } = require("./waveform");
const { fileUrl } = require("./protocol");

const VIDEO_EXT = ["mp4", "mov", "m4v", "mkv", "webm", "avi", "mts", "m2ts", "mpg", "mpeg", "3gp", "flv", "wmv", "mxf", "ts", "ogv"];
const AUDIO_EXT = ["mp3", "wav", "m4a", "aac", "flac", "ogg", "opus", "aif", "aiff", "wma", "caf"];
const IMAGE_EXT = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff", "avif", "heic"];

const IMPORT_FILTERS = [
  { name: "Media", extensions: [...VIDEO_EXT, ...AUDIO_EXT, ...IMAGE_EXT] },
  { name: "Video", extensions: VIDEO_EXT },
  { name: "Audio", extensions: AUDIO_EXT },
  { name: "Images", extensions: IMAGE_EXT },
];

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function even(n) {
  return Math.max(2, Math.round(n / 2) * 2);
}

// Fits display size inside 1920x1080 (or 1080x1920 for portrait), never upscaling.
function proxySize(width, height) {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const s = Math.min(1, 1920 / long, 1080 / short);
  return { width: even(width * s), height: even(height * s) };
}

function proxyArgs(media, output) {
  const { width, height } = proxySize(media.width || 1920, media.height || 1080);
  const args = ["-hide_banner", "-v", "error", "-nostats", "-progress", "pipe:1", "-y", "-i", media.path,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", `scale=${width}:${height}:flags=bicubic,setsar=1,format=yuv420p`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "160k", "-ac", "2",
    "-movflags", "+faststart", "-f", "mp4", output];
  return args;
}

function thumbnailArgs(input, timeSec, height, output) {
  const args = ["-hide_banner", "-v", "error", "-y"];
  if (timeSec > 0) args.push("-ss", timeSec.toFixed(3));
  args.push("-i", input, "-frames:v", "1", "-an", "-vf", `scale=-2:${height}:flags=bilinear`, "-q:v", "4", "-f", "image2", output);
  return args;
}

// Evenly spaced sample times (seconds) at the middle of each of `count` slots.
function thumbnailTimes(durationUs, count) {
  const dur = Math.max(0, durationUs) / US;
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(dur > 0 ? (dur * (i + 0.5)) / count : 0);
  return out;
}

function waveformArgs(input, sampleRate) {
  return ["-hide_banner", "-v", "error", "-i", input, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "-acodec", "pcm_s16le", "-"];
}

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

function createMedia({ cacheDir, dialog = null, emit = () => {}, platform = process.platform } = {}) {
  if (!cacheDir) throw new Error("createMedia needs cacheDir");
  const dirs = {
    thumbs: path.join(cacheDir, "thumbs"),
    waveforms: path.join(cacheDir, "waveforms"),
    proxies: path.join(cacheDir, "proxies"),
  };
  const once = dedupe();
  const quick = limit(4); // short ffmpeg runs (thumbnails, waveforms)
  const heavy = limit(1); // proxies
  const probeCache = new Map(); // key → media

  async function fileKey(filePath) {
    if (typeof filePath !== "string" || !filePath) throw new Error("A file path is required");
    const stat = await fsp.stat(filePath);
    const key = crypto.createHash("sha1").update(`${path.resolve(filePath)}|${stat.mtimeMs}|${stat.size}`).digest("hex").slice(0, 24);
    return { key, stat };
  }

  async function probe(filePath) {
    const { key } = await fileKey(filePath);
    if (probeCache.has(key)) return { ...probeCache.get(key) };
    return once(`probe:${key}`, async () => {
      const media = await probeFile(filePath);
      media.needsProxy = needsProxy(media, platform);
      probeCache.set(key, media);
      return { ...media };
    });
  }

  async function importDialog(win) {
    if (!dialog) throw new Error("No dialog available");
    const result = await dialog.showOpenDialog(win || undefined, {
      title: "Import media",
      buttonLabel: "Import",
      properties: ["openFile", "multiSelections"],
      filters: IMPORT_FILTERS,
    });
    if (result.canceled || !result.filePaths.length) return [];
    return importPaths(result.filePaths);
  }

  // Probes several files; failures are returned as { path, name, error } so the UI can report them.
  function importPaths(paths) {
    return Promise.all(
      paths.map((p) => probe(p).catch((e) => ({ path: p, name: path.basename(p), error: e.message })))
    );
  }

  async function thumbnails(filePath, { count = 10, height = 90 } = {}) {
    count = clampInt(count, 1, 300, 10);
    height = even(clampInt(height, 16, 1080, 90));
    const { key } = await fileKey(filePath);
    const dir = path.join(dirs.thumbs, `${key}-h${height}-n${count}`);
    const files = Array.from({ length: count }, (_, i) => path.join(dir, `${String(i).padStart(4, "0")}.jpg`));
    return once(`thumbs:${dir}`, async () => {
      const urls = () => files.map((f) => fileUrl(f));
      if (await exists(path.join(dir, "done"))) return urls();
      const media = await probe(filePath);
      if (media.kind === "audio") throw new Error("Audio files have no thumbnails");
      await fsp.mkdir(dir, { recursive: true });
      if (media.kind === "image") {
        await quick(() => run(ffmpegPath, thumbnailArgs(filePath, 0, height, files[0])));
        for (let i = 1; i < count; i += 1) await fsp.copyFile(files[0], files[i]);
      } else {
        const times = thumbnailTimes(media.duration, count);
        await Promise.all(times.map((t, i) => quick(() => run(ffmpegPath, thumbnailArgs(filePath, t, height, files[i])))));
        // Seeking past the last decodable frame can yield no output: reuse a neighbour.
        for (let i = 0; i < count; i += 1) {
          if (await exists(files[i])) continue;
          const j = i > 0 ? i - 1 : files.findIndex((f, k) => k > 0 && fs.existsSync(f));
          if (j >= 0 && (await exists(files[j]))) await fsp.copyFile(files[j], files[i]);
          else await run(ffmpegPath, thumbnailArgs(filePath, 0, height, files[i]));
        }
      }
      await fsp.writeFile(path.join(dir, "done"), "");
      return urls();
    });
  }

  async function waveform(filePath, { peaksPerSecond = 100 } = {}) {
    peaksPerSecond = clampInt(peaksPerSecond, 1, 1000, 100);
    const { key } = await fileKey(filePath);
    const file = path.join(dirs.waveforms, `${key}-p${peaksPerSecond}.json`);
    return once(`wave:${file}`, async () => {
      try {
        return JSON.parse(await fsp.readFile(file, "utf8"));
      } catch {}
      const media = await probe(filePath);
      let peaks = [];
      if (media.hasAudio) {
        const sampleRate = decodeRate(peaksPerSecond);
        const acc = new PeakAccumulator(sampleRate, peaksPerSecond);
        await quick(() => run(ffmpegPath, waveformArgs(filePath, sampleRate), { onStdout: (chunk) => acc.push(chunk) }));
        peaks = acc.finish();
      }
      const result = { peaks, peaksPerSecond, duration: media.duration };
      await fsp.mkdir(dirs.waveforms, { recursive: true });
      await writeAtomic(file, JSON.stringify(result));
      return result;
    });
  }

  async function proxy(filePath) {
    const media = await probe(filePath);
    if (!media.needsProxy) return { path: filePath, proxied: false };
    const { key } = await fileKey(filePath);
    const out = path.join(dirs.proxies, `${key}.mp4`);
    return once(`proxy:${out}`, async () => {
      if (await exists(out)) return { path: out, proxied: true };
      await fsp.mkdir(dirs.proxies, { recursive: true });
      const tmp = `${out}.${process.pid}.tmp`;
      const total = media.duration || 1;
      emit("media:progress", { path: filePath, task: "proxy", progress: 0 });
      await heavy(() =>
        new Promise((resolve, reject) => {
          const child = spawn(ffmpegPath, proxyArgs(media, tmp), { windowsHide: true });
          let stderr = "";
          let buffered = "";
          let last = 0;
          child.stdout.on("data", (chunk) => {
            buffered += chunk.toString();
            const lines = buffered.split("\n");
            buffered = lines.pop();
            for (const line of lines) {
              const m = /^out_time_us=(\d+)/.exec(line);
              if (!m) continue;
              const progress = Math.min(0.999, Number(m[1]) / total);
              const now = Date.now();
              if (now - last > 250) {
                last = now;
                emit("media:progress", { path: filePath, task: "proxy", progress });
              }
            }
          });
          child.stderr.on("data", (c) => (stderr = (stderr + c).slice(-8000)));
          child.on("error", reject);
          child.on("close", (code) => (code === 0 ? resolve() : reject(processError(ffmpegPath, code, stderr))));
        })
      ).catch(async (e) => {
        await fsp.rm(tmp, { force: true });
        emit("media:progress", { path: filePath, task: "proxy", progress: 1, error: e.message });
        throw e;
      });
      await fsp.rename(tmp, out);
      emit("media:progress", { path: filePath, task: "proxy", progress: 1, done: true, proxyPath: out });
      return { path: out, proxied: true };
    });
  }

  return { probe, import: importDialog, importPaths, thumbnails, waveform, proxy, fileUrl, dirs };
}

module.exports = {
  createMedia,
  proxyArgs,
  proxySize,
  thumbnailArgs,
  thumbnailTimes,
  waveformArgs,
  IMPORT_FILTERS,
  VIDEO_EXT,
  AUDIO_EXT,
  IMAGE_EXT,
};
