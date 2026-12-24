"use strict";
// Export jobs. The renderer (in a hidden export window) renders frames with the
// engine and streams them here; FFmpeg encodes them. Electron pieces (window
// creation, event broadcast) are injected so this runs in plain node for tests.

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const bins = require("./bins");
const A = require("./export-args");

function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  throw new Error("Expected binary data (Uint8Array, Float32Array or ArrayBuffer)");
}

function createExporter({
  ffmpegPath = bins.ffmpegPath,
  openWindow = null, // (jobId, options) → { close() } | null
  emit = () => {}, // (channel, payload)
  tmpRoot = os.tmpdir(),
  env = null, // { platform, arch, encoders: Set } — defaults to the bundled ffmpeg's encoders
  progressInterval = 100,
} = {}) {
  const jobs = new Map();

  function getJob(jobId) {
    const job = jobs.get(jobId);
    if (!job) throw new Error(`Unknown export job: ${jobId}`);
    return job;
  }

  function progress(job, extra = {}, force = false) {
    const now = Date.now();
    if (!force && now - job.lastEmit < progressInterval) return;
    job.lastEmit = now;
    const elapsed = (now - job.startedAt) / 1000;
    emit("export:progress", {
      jobId: job.id,
      frame: job.framesWritten,
      frames: job.options.frames,
      fps: elapsed > 0 ? Math.round((job.framesWritten / elapsed) * 10) / 10 : 0,
      stage: job.stage,
      done: false,
      error: null,
      path: null,
      ...extra,
    });
  }

  async function cleanup(job, { delayClose = 0 } = {}) {
    if (job.window) {
      const win = job.window;
      job.window = null;
      const close = () => {
        try {
          win.close();
        } catch {}
      };
      // On success, let the finish() reply reach the export window before it goes.
      if (delayClose) setTimeout(close, delayClose).unref?.();
      else close();
    }
    await fsp.rm(job.tmpDir, { recursive: true, force: true }).catch(() => {});
    jobs.delete(job.id);
  }

  // Ends a job that did not complete: kills processes, removes partial output.
  async function abort(job, message, { cancelled = false } = {}) {
    if (job.status === "done" || job.status === "failed" || job.status === "cancelled") return;
    job.status = cancelled ? "cancelled" : "failed";
    job.error = new Error(message);
    job.abort.abort();
    if (job.child && job.child.exitCode == null) {
      try {
        job.child.stdin.destroy();
      } catch {}
      job.child.kill("SIGKILL");
    }
    for (const waiter of job.drainWaiters.splice(0)) waiter.reject(job.error);
    await fsp.rm(job.partial, { force: true }).catch(() => {});
    progress(job, { done: true, error: message, cancelled }, true);
    await cleanup(job);
  }

  function spawnFrameEncoder(job, args) {
    const child = spawn(ffmpegPath, args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (c) => (stderr = (stderr + c).slice(-8000)));
    child.stdin.on("error", () => {}); // EPIPE when ffmpeg dies; reported via exit
    child.stdin.on("drain", () => {
      for (const waiter of job.drainWaiters.splice(0)) waiter.resolve();
    });
    job.exited = new Promise((resolve) => {
      child.on("error", (e) => resolve({ code: -1, error: e }));
      child.on("close", (code) => resolve({ code, stderr }));
    }).then((result) => {
      if (result.code !== 0 && job.status === "running") {
        const msg = result.error ? result.error.message : bins.processError(ffmpegPath, result.code, result.stderr).message;
        abort(job, `Encoder failed: ${msg}`);
      }
      for (const waiter of job.drainWaiters.splice(0)) waiter.reject(job.error || new Error("Encoder exited"));
      return result;
    });
    return child;
  }

  async function start(raw) {
    const options = A.normalizeExportOptions(raw);
    const encEnv = env || { platform: process.platform, arch: process.arch, encoders: await bins.encoders() };
    const id = `exp_${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;
    await fsp.mkdir(path.dirname(options.path), { recursive: true });
    const tmpDir = await fsp.mkdtemp(path.join(tmpRoot, "openedit-export-"));
    const job = {
      id,
      options,
      env: encEnv,
      tmpDir,
      partial: path.join(path.dirname(options.path), `.${path.basename(options.path)}.${id}.partial`),
      videoFile: path.join(tmpDir, options.codec === "gif" ? "frames.mkv" : `video${A.VIDEO_FORMATS[options.format]?.ext || ".bin"}`),
      audio: null,
      child: null,
      exited: null,
      drainWaiters: [],
      framesWritten: 0,
      startedAt: Date.now(),
      lastEmit: 0,
      status: "running",
      stage: options.audioOnly ? "audio" : "render",
      abort: new AbortController(),
      window: null,
      encoder: null,
      finishing: false,
    };
    if (!options.audioOnly) {
      const { args, encoder } = A.frameEncoderArgs(options, job.videoFile, encEnv);
      job.encoder = encoder;
      job.child = spawnFrameEncoder(job, args);
    }
    jobs.set(id, job);
    progress(job, {}, true);
    if (openWindow) {
      try {
        job.window = openWindow(id, options);
      } catch (e) {
        await abort(job, `Cannot open export window: ${e.message}`);
        throw e;
      }
    }
    return { jobId: id, path: options.path, frames: options.frames, width: options.width, height: options.height, encoder: job.encoder };
  }

  function job(jobId) {
    const j = getJob(jobId);
    return { jobId, ...j.options };
  }

  function ensureRunning(j) {
    if (j.status !== "running") throw j.error || new Error(`Export job is ${j.status}`);
  }

  async function frame(jobId, data) {
    const j = getJob(jobId);
    ensureRunning(j);
    if (j.options.audioOnly) return { frame: 0 };
    const buf = toBuffer(data);
    const expected = j.options.width * j.options.height * 4;
    if (buf.length !== expected) throw new Error(`Frame is ${buf.length} bytes, expected ${expected} (${j.options.width}x${j.options.height} RGBA)`);
    const ok = j.child.stdin.write(buf);
    j.framesWritten += 1;
    if (!ok) {
      // Backpressure: do not resolve until ffmpeg has taken the data.
      await new Promise((resolve, reject) => j.drainWaiters.push({ resolve, reject }));
    }
    progress(j);
    return { frame: j.framesWritten };
  }

  async function audio(jobId, data, sampleRate, channels) {
    const j = getJob(jobId);
    ensureRunning(j);
    if (j.options.codec === "gif") return { samples: 0 };
    sampleRate = Math.round(Number(sampleRate));
    channels = Math.round(Number(channels));
    if (!(sampleRate >= 8000 && sampleRate <= 192000)) throw new Error("sampleRate must be 8000..192000");
    if (!(channels >= 1 && channels <= 8)) throw new Error("channels must be 1..8");
    const buf = toBuffer(data);
    if (buf.length % (4 * channels) !== 0) throw new Error("Audio must be interleaved Float32 frames");
    if (j.audio && (j.audio.sampleRate !== sampleRate || j.audio.channels !== channels)) {
      throw new Error("Audio format changed between calls");
    }
    if (!j.audio) j.audio = { file: path.join(j.tmpDir, "audio.f32"), sampleRate, channels, samples: 0 };
    await fsp.appendFile(j.audio.file, buf);
    j.audio.samples += buf.length / 4 / channels;
    return { samples: j.audio.samples };
  }

  async function step(j, stage, args) {
    j.stage = stage;
    progress(j, {}, true);
    await bins.run(ffmpegPath, args, { signal: j.abort.signal });
    ensureRunning(j);
  }

  async function finish(jobId) {
    const j = getJob(jobId);
    ensureRunning(j);
    if (j.finishing) throw new Error("Export is already finishing");
    j.finishing = true;
    const { options } = j;
    try {
      if (options.audioOnly) {
        if (!j.audio || !j.audio.samples) throw new Error("No audio to export");
        await step(j, "encode", A.audioOnlyArgs(options, j.audio, j.partial));
      } else {
        if (!j.framesWritten) throw new Error("No frames were rendered");
        j.stage = "encode";
        progress(j, {}, true);
        await new Promise((resolve) => j.child.stdin.end(resolve));
        const result = await j.exited;
        ensureRunning(j);
        if (result.code !== 0) throw new Error("Encoder failed");
        if (options.codec === "gif") {
          const palette = path.join(j.tmpDir, "palette.png");
          await step(j, "palette", A.gifPaletteArgs(j.videoFile, palette));
          await step(j, "gif", A.gifEncodeArgs(j.videoFile, palette, j.partial));
        } else {
          const audioIn = options.includeAudio === false || !j.audio || !j.audio.samples ? null : j.audio;
          await step(j, "mux", A.muxArgs(options, j.videoFile, audioIn, j.partial));
        }
      }
      ensureRunning(j);
      await fsp.rename(j.partial, options.path);
      j.status = "done";
      j.stage = "done";
      progress(j, { done: true, path: options.path }, true);
      await cleanup(j, { delayClose: 500 });
      return { path: options.path };
    } catch (e) {
      if (j.status === "running") await abort(j, e.message);
      throw j.status === "cancelled" ? new Error("Cancelled") : e;
    }
  }

  async function cancel(jobId) {
    const j = jobs.get(jobId);
    if (!j) return false;
    await abort(j, "Cancelled", { cancelled: true });
    return true;
  }

  // Renderer-reported failure (e.g. a frame could not be drawn).
  async function failJob(jobId, message) {
    const j = jobs.get(jobId);
    if (!j) return false;
    await abort(j, String(message || "Export failed"));
    return true;
  }

  // Called when the export window goes away before finishing.
  function windowGone(jobId, reason = "Export window closed") {
    const j = jobs.get(jobId);
    if (!j) return;
    j.window = null;
    if (j.status === "running" && !j.finishing) abort(j, reason);
  }

  async function cancelAll() {
    await Promise.all([...jobs.keys()].map((id) => cancel(id)));
  }

  return { start, job, frame, audio, finish, cancel, fail: failJob, windowGone, cancelAll, jobs };
}

module.exports = { createExporter, toBuffer };
