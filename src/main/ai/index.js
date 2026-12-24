"use strict";
// Openedit local AI services (window.openedit.ai). Everything runs on this
// machine: ffmpeg for audio/video plumbing, whisper.cpp or ONNX Whisper for
// captions, Kokoro-82M for speech, MODNet for cut-outs, YOLOS-tiny for
// reframing, HT-Demucs for stem separation, and own DSP for beats/loudness.
// Models are downloaded on first use into <userData>/models.
//
// createAi() takes plain paths and an emit(channel, payload) function so it
// runs under node in tests; registerAiIpc() wires it to ipcMain.

const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { ffmpegPath, dedupe, limit } = require("../bins");
const { probeFile } = require("../probe");
const { clamp, finiteOr, hash, withTempDir, spawnProcess, exists } = require("./util");
const ff = require("./ffargs");
const { MODELS } = require("./models");
const { createDownloader } = require("./download");
const { createPool } = require("./pool");
const { splitCues, wordsFromWhisperCpp, wordsFromChunks } = require("./cues");
const { buildReframe } = require("./reframe");
const tts = require("./tts");
const audio = require("./audio");
const whisperCpp = require("./whisper-cpp");

const PROGRESS_CHANNEL = "ai:progress";
const AUDIO_TASKS = new Set(["denoise", "enhance", "normalize", "vocals", "instrumental"]);

function req(value, message) {
  if (!value) throw new Error(message);
  return value;
}

function int(value, fallback = 0) {
  return Math.max(0, Math.round(finiteOr(value, fallback)));
}

function execText(bin, args) {
  return new Promise((resolve) => execFile(bin, args, { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err ? "" : String(stdout))));
}

function createAi({ userData, emit = () => {}, env = process.env, platform = process.platform, idle } = {}) {
  req(userData, "createAi needs userData");
  const dirs = {
    models: path.join(userData, "models"),
    hf: path.join(userData, "models", "hf"),
    generated: path.join(userData, "generated"),
  };
  const downloader = createDownloader({ dir: dirs.models });
  const pool = createPool({ workerData: { modelsDir: dirs.models, hfDir: dirs.hf }, idle: { speech: 300_000, vision: 180_000, audio: 60_000, ...(idle || {}) } });
  const once = dedupe();
  const ffmpegJobs = limit(Math.max(2, Math.min(4, os.cpus().length >> 1)));
  const probeCache = new Map();

  function progress(task, p, message, extra = {}) {
    emit(PROGRESS_CHANNEL, { task, progress: p == null ? null : clamp(p, 0, 1), message, ...extra });
  }

  // Worker/downloader progress → { task, progress, message } with the
  // task's own progress mapped into [from, to].
  function relay(task, from = 0, to = 1) {
    return (p) => {
      if (!p) return;
      if (p.download) return progress(task, p.progress, p.message, { download: true });
      progress(task, p.progress == null ? null : from + (to - from) * p.progress, p.message, p.frame != null ? { frame: p.frame, frames: p.frames } : {});
    };
  }

  async function ensureModel(key, task) {
    const spec = MODELS[key];
    return downloader.ensure(spec, (p) => progress(task, p.progress, p.message, { download: true, model: key }));
  }

  async function probe(file) {
    req(typeof file === "string" && file, "A file path is required");
    const stat = await fsp.stat(file).catch(() => null);
    if (!stat) throw new Error(`File not found: ${path.basename(file)}`);
    const key = `${file}|${stat.mtimeMs}|${stat.size}`;
    if (!probeCache.has(key)) {
      const p = once(`probe:${key}`, () => probeFile(file));
      p.catch(() => probeCache.delete(key));
      probeCache.set(key, p);
    }
    return probeCache.get(key);
  }

  async function outputPath(prefix, ext, ...keyParts) {
    await fsp.mkdir(dirs.generated, { recursive: true });
    return path.join(dirs.generated, `${prefix}-${hash(...keyParts)}.${ext}`);
  }

  async function fileKey(file) {
    const stat = await fsp.stat(file);
    return `${path.resolve(file)}|${stat.mtimeMs}|${stat.size}`;
  }

  async function wavDuration(file) {
    const media = await probeFile(file);
    return media.duration;
  }

  // ---------------------------------------------------------------- voices
  let systemVoices = null;
  async function voices() {
    if (!systemVoices) {
      systemVoices = platform === "darwin" ? execText("/usr/bin/say", ["-v", "?"]).then(tts.parseSayVoices) : Promise.resolve([]);
    }
    const system = await systemVoices;
    return [...tts.kokoroVoices(), ...system].map(({ id, name, language, group, gender }) => ({ id, name, language, group, ...(gender ? { gender } : {}) }));
  }

  // ---------------------------------------------------------------- tts
  async function speak({ text, voice, speed = 1 } = {}) {
    const clean = tts.cleanText(text);
    req(clean, "Type some text first.");
    const v = tts.parseVoiceId(voice || tts.DEFAULT_VOICE);
    const rate = clamp(finiteOr(speed, 1), 0.5, 2);
    const output = await outputPath("tts", "wav", v.engine, v.name, rate, clean);
    if (exists(output)) return { path: output, duration: await wavDuration(output) };
    progress("tts", 0, "Preparing the voice…");
    if (v.engine === "system") {
      req(platform === "darwin", "System voices are only available on macOS.");
      await withTempDir((tempDir) => tts.sayToWav({ name: v.name, text: clean, speed: rate, output, tempDir, run: (bin, args) => spawnProcess(bin, args), ffmpegPath, atempoChain: ff.atempoChain }));
    } else {
      const chunks = tts.chunkText(clean);
      req(chunks.length, "There is nothing to read in this text.");
      await pool.run("speech", "tts-kokoro", { chunks, voice: v.name, speed: rate, output }, relay("tts"));
    }
    progress("tts", 1, "Voice ready");
    return { path: output, duration: await wavDuration(output) };
  }

  // ---------------------------------------------------------------- captions
  function normalizeSegments(segments) {
    if (!Array.isArray(segments)) throw new Error("captions() needs segments");
    return segments
      .filter((s) => s && typeof s.path === "string" && s.path && Number(s.duration) > 0)
      .map((s) => ({ path: s.path, start: int(s.start), duration: int(s.duration), sourceStart: int(s.sourceStart), speed: clamp(finiteOr(s.speed, 1) || 1, 0.05, 100), reverse: Boolean(s.reverse) }));
  }

  async function captions({ segments, language = null, quality = "standard", engine = "auto", maxChars, maxWords } = {}) {
    const list = normalizeSegments(segments);
    const withAudio = [];
    for (const seg of list) {
      const media = await probe(seg.path).catch(() => null);
      if (media && media.hasAudio) withAudio.push(seg);
    }
    if (!withAudio.length) throw new Error("There is no audio on the timeline to caption.");
    const origin = Math.min(...withAudio.map((s) => s.start));
    const end = Math.max(...withAudio.map((s) => s.start + s.duration));
    const lang = language && language !== "auto" ? String(language).toLowerCase() : null;
    const accurate = quality === "accurate" || quality === "small";
    progress("captions", 0, "Preparing audio…");
    return withTempDir(async (tempDir) => {
      const wav = path.join(tempDir, "mix.wav");
      await ffmpegJobs(() => spawnProcess(ffmpegPath, ff.mixArgs(withAudio, { output: wav, origin, totalUs: end - origin })));
      progress("captions", 0.05, "Recognising speech…");
      let words = null;
      let detected = lang;
      const bin = engine === "onnx" ? null : whisperCpp.findWhisperCli(env);
      if (bin) {
        try {
          const model = await ensureModel(accurate ? "whisper-small" : "whisper-base", "captions");
          progress("captions", 0.08, "Recognising speech…");
          const json = await whisperCpp.transcribe({ bin, model, input: wav, language: lang, tempDir, onProgress: (p) => progress("captions", 0.08 + 0.9 * p, "Recognising speech…") });
          detected = lang || (json.result && json.result.language) || null;
          words = wordsFromWhisperCpp(json, { language: detected });
        } catch (e) {
          if (engine === "whisper.cpp") throw e;
          console.warn("[openedit] whisper-cli failed, using ONNX Whisper:", e.message);
        }
      }
      if (!words) {
        const result = await pool.run("speech", "asr-onnx", { audioPath: wav, language: lang, accurate }, relay("captions", 0.05, 0.98));
        detected = result.language || lang;
        words = wordsFromChunks(result.chunks, { language: detected });
      }
      const cues = splitCues(words, { language: detected, maxChars, maxWords, offset: origin });
      progress("captions", 1, `Found ${cues.length} captions`);
      return { cues, language: detected };
    });
  }

  // ---------------------------------------------------------------- background removal
  async function removeBackground({ path: file, kind, start = 0, duration = 0 } = {}) {
    const media = await probe(file);
    const image = kind === "image" || media.kind === "image";
    if (!image && media.kind !== "video") throw new Error("Background removal works on videos and images.");
    if (!media.width || !media.height) throw new Error("Could not read the picture size.");
    const startUs = image ? 0 : int(start);
    const available = Math.max(0, media.duration - startUs);
    const durUs = image ? 0 : Math.min(int(duration) || available, available || int(duration));
    if (!image && durUs <= 0) throw new Error("The clip range is empty.");
    const { width, height } = ff.workSize(media.width, media.height, image ? 4096 : 1920);
    const fps = image ? 1 : clamp(media.fps > 0 && media.fps <= 120 ? media.fps : 30, 1, 60);
    const output = await outputPath("cutout", image ? "png" : "webm", await fileKey(file), startUs, durUs, width, height, fps, "modnet-v1");
    // The output covers exactly the requested range, so a cached file is reused.
    if (exists(output)) return { path: output, duration: image ? null : durUs, sourceStart: 0, width, height };
    progress("removebg", 0, "Preparing…");
    const modelPath = await ensureModel("modnet", "removebg");
    const result = await pool.run(
      "vision",
      "matte",
      { path: file, kind: image ? "image" : "video", start: startUs, duration: durUs, width, height, fps, audio: !image && media.hasAudio ? { path: file, start: startUs, duration: durUs } : null, output, modelPath },
      relay("removebg")
    );
    progress("removebg", 1, "Background removed");
    return { path: result.path, duration: result.duration, sourceStart: 0, width, height, fps: result.fps };
  }

  // ---------------------------------------------------------------- audio
  async function processAudio({ task, path: file, start = 0, duration = 0, strength = "medium", intensity = 60, target, truePeak = -1 } = {}) {
    if (!AUDIO_TASKS.has(task)) throw new Error(`Unknown audio task: ${task}`);
    const media = await probe(file);
    if (!media.hasAudio) throw new Error("This clip has no sound.");
    const startUs = int(start);
    const durUs = int(duration) || Math.max(0, media.duration - startUs);
    const channels = clamp(media.channels || 2, 1, 2);
    const options = task === "denoise" ? { strength } : task === "enhance" ? { intensity, target: target ?? -16 } : task === "normalize" ? { target: ff.loudnessTarget(target) } : {};
    const output = await outputPath(task, "wav", await fileKey(file), startUs, durUs, options, "v2");
    const done = async (extra = {}) => ({ path: output, duration: await wavDuration(output), ...extra });
    if (exists(output) && task !== "vocals" && task !== "instrumental") return done();
    progress("audio", null, task === "normalize" ? "Measuring loudness…" : "Processing audio…", { op: task });
    const range = { path: file, start: startUs, duration: durUs, output, channels };
    if (task === "denoise") {
      await pool.run("audio", "denoise", { ...range, strength }, relay("audio"));
      return done();
    }
    if (task === "enhance") return done(await ffmpegJobs(() => audio.enhance({ ...range, intensity, target: target ?? -16, truePeak })));
    if (task === "normalize") {
      const info = await ffmpegJobs(() => audio.normalize({ ...range, target, truePeak }));
      progress("audio", 1, `Normalized loudness to ${info.target} LUFS`, { op: task });
      return done(info);
    }
    // vocals / instrumental
    // A result from the simple fallback is tried again with the model.
    if (exists(output) && !exists(`${output}.basic`)) return done({ quality: "high" });
    try {
      const modelPath = await ensureModel("htdemucs", "audio");
      await pool.run("audio", "separate", { path: file, start: startUs, duration: durUs, stem: task, output, modelPath }, relay("audio"));
      await fsp.rm(`${output}.basic`, { force: true });
      return done({ quality: "high", model: "htdemucs" });
    } catch (e) {
      console.warn("[openedit] HT-Demucs separation failed, using the mid/side fallback:", e.message);
      await ffmpegJobs(() => audio.basicSeparation({ ...range, stem: task }));
      await fsp.writeFile(`${output}.basic`, e.message).catch(() => {});
      return done({ quality: "basic", reason: e.message });
    }
  }

  // ---------------------------------------------------------------- beats
  async function beats({ path: file, start = 0, duration = 0, level = 1 } = {}) {
    const media = await probe(file);
    if (!media.hasAudio) throw new Error("This clip has no sound.");
    progress("beats", 0, "Finding beats…");
    const result = await pool.run("audio", "beats", { path: file, start: int(start), duration: int(duration), level: level === 2 ? 2 : 1 }, relay("beats"));
    progress("beats", 1, `Found ${result.beats.length} beats`);
    return result;
  }

  // ---------------------------------------------------------------- reframe
  async function reframe({ path: file, start = 0, duration = 0, canvas, width, height, smoothness = 2 } = {}) {
    req(canvas && canvas.width > 0 && canvas.height > 0, "reframe() needs the canvas size");
    const media = await probe(file);
    const src = { width: Number(width) || media.width, height: Number(height) || media.height };
    req(src.width > 0 && src.height > 0, "Could not read the picture size.");
    const startUs = media.kind === "image" ? 0 : int(start);
    const available = Math.max(0, media.duration - startUs);
    const durUs = media.kind === "image" ? 0 : Math.min(int(duration) || available, available || int(duration));
    progress("reframe", 0, "Tracking the subject…");
    const modelPath = await ensureModel("yolos-tiny", "reframe");
    const interval = 250_000;
    const { samples } = await pool.run("vision", "detect", { path: file, start: startUs, duration: durUs, width: src.width, height: src.height, interval, image: media.kind === "image", modelPath }, relay("reframe"));
    const result = buildReframe(samples, { src, canvas, smoothness, interval });
    progress("reframe", 1, "Reframed");
    return { ...result, tracked: samples.filter((s) => s.u != null).length, samples: samples.length };
  }

  // ---------------------------------------------------------------- recording
  async function saveRecording(data) {
    const bytes = data instanceof Uint8Array ? data : data && data.buffer ? new Uint8Array(data.buffer) : null;
    req(bytes && bytes.length > 0, "The recording is empty.");
    await fsp.mkdir(dirs.generated, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const base = path.join(dirs.generated, `recording-${stamp}-${hash(String(Math.random())).slice(0, 6)}`);
    const webm = `${base}.webm`;
    const m4a = `${base}.m4a`;
    await fsp.writeFile(webm, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    try {
      await spawnProcess(ffmpegPath, ff.recordingArgs(webm, m4a));
    } finally {
      await fsp.rm(webm, { force: true });
    }
    return { path: m4a, duration: await wavDuration(m4a) };
  }

  return {
    voices,
    tts: speak,
    captions,
    removeBackground,
    processAudio,
    beats,
    reframe,
    saveRecording,
    dirs,
    dispose: () => pool.terminate(),
  };
}

const CHANNELS = {
  "ai:voices": "voices",
  "ai:tts": "tts",
  "ai:captions": "captions",
  "ai:remove-background": "removeBackground",
  "ai:process-audio": "processAudio",
  "ai:beats": "beats",
  "ai:reframe": "reframe",
  "ai:save-recording": "saveRecording",
};

function registerAiIpc(ipcMain, ai) {
  for (const [channel, method] of Object.entries(CHANNELS)) {
    ipcMain.handle(channel, (_event, arg) => ai[method](arg));
  }
}

module.exports = { createAi, registerAiIpc, CHANNELS, PROGRESS_CHANNEL };
