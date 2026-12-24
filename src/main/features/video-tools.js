"use strict";
// Video tools in the main process: stabilise, smooth slow-mo, frame
// interpolation, reverse, deflicker, denoise and enhance, plus gray frames for
// the motion tracker. Every job reports progress and can be cancelled.

const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { run } = require("../bins");
const { probeFile } = require("../probe");
const A = require("./video-tools-args");

const US = 1_000_000;
const MAX_TRACK_FRAMES = 1500;

// Reads ffmpeg's -progress stream and reports 0..1 of `durationUs`.
function progressReader(durationUs, report) {
  let rest = "";
  return (chunk) => {
    const lines = (rest + chunk.toString()).split("\n");
    rest = lines.pop();
    for (const line of lines) {
      const match = /^out_time_us=(\d+)/.exec(line) || /^out_time_ms=(\d+)/.exec(line);
      if (match && durationUs > 0) report(Math.min(1, Number(match[1]) / durationUs));
    }
  };
}

const STAGES = { deflicker: "Removing flicker", denoise: "Reducing noise", stabilize: "Stabilizing", reverse: "Reversing", slowmo: "Smoothing slow motion", interpolate: "Interpolating frames", enhance: "Enhancing" };

function createVideoTools({ ffmpegPath, directory }) {
  const jobs = new Map(); // jobId → AbortController
  let capabilityPromise = null;

  function capabilities() {
    capabilityPromise ||= Promise.all([run(ffmpegPath, ["-hide_banner", "-filters"]), run(ffmpegPath, ["-hide_banner", "-encoders"])])
      .then(([filters, encoders]) => {
        const has = (text, name) => new RegExp(`\\s${name}\\s`).test(text);
        const f = filters.stdout.toString();
        const e = encoders.stdout.toString();
        return {
          vidstab: has(f, "vidstabdetect") && has(f, "vidstabtransform"),
          minterpolate: has(f, "minterpolate"),
          nlmeans: has(f, "nlmeans"),
          encoder: has(e, "libx264") ? "libx264" : has(e, "h264_videotoolbox") ? "h264_videotoolbox" : "mpeg4",
        };
      })
      .catch((error) => {
        capabilityPromise = null;
        throw error;
      });
    return capabilityPromise;
  }

  const ffmpeg = (args, signal, onStdout) => run(ffmpegPath, args, { signal, onStdout });

  // One step: reads `source` ({ input, startUs, durationUs }) and writes `output`.
  async function step(spec, source, output, { signal, report, temp, encoder, vidstab }) {
    const media = await probeFile(source.input);
    const length = source.durationUs || media.duration;
    const common = { ...source, output, encoder, hasAudio: media.hasAudio };
    const read = (from, to) => progressReader(length, (p) => report(from + (to - from) * p));

    if (spec.type === "deflicker") return ffmpeg(A.deflickerArgs({ ...common, strength: spec.strength, mode: spec.mode }), signal, read(0, 1));
    if (spec.type === "denoise") return ffmpeg(A.denoiseArgs({ ...common, level: spec.level, method: spec.method }), signal, read(0, 1));
    if (spec.type === "stabilize") {
      if (!vidstab) return ffmpeg(A.deshakeArgs({ ...common, level: spec.level }), signal, read(0, 1));
      const trf = path.join(temp, "motion.trf");
      await ffmpeg(A.stabilizeDetectArgs({ ...source, trf, level: spec.level }), signal, read(0, 0.45));
      return ffmpeg(A.stabilizeTransformArgs({ ...common, trf, level: spec.level }), signal, read(0.45, 1));
    }
    if (spec.type === "slowmo" || spec.type === "interpolate") {
      const fps = spec.type === "slowmo" ? A.slowMoFps(media.fps, spec.speed) : spec.fps;
      return ffmpeg(A.interpolateArgs({ ...common, fps, mode: spec.mode }), signal, read(0, 1));
    }
    if (spec.type === "enhance") {
      if (spec.target !== "source" && length > A.ENHANCE_MAX_SECONDS * US + US / 2) throw new Error(`Super resolution works on clips up to ${A.ENHANCE_MAX_SECONDS} seconds.`);
      return ffmpeg(A.enhanceArgs({ ...common, width: media.width, height: media.height, target: spec.target, sharpness: spec.sharpness, denoise: spec.denoise !== false }), signal, read(0, 1));
    }
    if (spec.type === "reverse") return reverse(source, media, length, output, { signal, report, temp, encoder });
    throw new Error(`Unknown video step ${spec.type}`);
  }

  async function reverse(source, media, length, output, { signal, report, temp, encoder }) {
    const fps = media.fps || 30;
    const chunks = A.reverseChunkPlan({ durationUs: length, width: media.width, height: media.height, fps });
    const files = [];
    for (const chunk of [...chunks].reverse()) {
      const file = path.join(temp, `reverse-${chunk.index}.mp4`);
      const done = files.length / chunks.length;
      const share = 0.9 / chunks.length;
      await ffmpeg(A.reverseChunkArgs({ input: source.input, startUs: source.startUs, fps, chunk, output: file, encoder }), signal, progressReader((chunk.frames / fps) * US, (p) => report(done * 0.9 + share * p)));
      // A chunk that starts past the last frame comes out empty.
      const size = await fsp.stat(file).then((s) => s.size, () => 0);
      if (size > 1000) files.push(file);
    }
    if (!files.length) throw new Error("There are no frames to reverse.");
    let audio = null;
    if (media.hasAudio) {
      audio = path.join(temp, "reverse.wav");
      await ffmpeg(A.reverseAudioArgs({ input: source.input, startUs: source.startUs, durationUs: length, output: audio }), signal);
    }
    const listFile = path.join(temp, "reverse.txt");
    await fsp.writeFile(listFile, A.concatList(files));
    await ffmpeg(A.reverseConcatArgs({ listFile, audio, output }), signal);
    report(1);
  }

  async function withJob(jobId, work) {
    if (jobs.has(jobId)) throw new Error("That job is already running.");
    const controller = new AbortController();
    jobs.set(jobId, controller);
    try {
      return await work(controller.signal);
    } finally {
      jobs.delete(jobId);
    }
  }

  async function describe(file) {
    const media = await probeFile(file);
    return { path: file, duration: media.duration, width: media.width, height: media.height, fps: media.fps, hasAudio: media.hasAudio };
  }

  // options: { jobId, input, startUs, durationUs, steps: [{ type, ... }] }
  function process(options = {}, onProgress = () => {}) {
    const { jobId = crypto.randomUUID(), input, startUs = 0, durationUs = 0 } = options;
    const steps = [...(options.steps || [])].sort((a, b) => A.TASKS.indexOf(a.type) - A.TASKS.indexOf(b.type));
    return withJob(jobId, async (signal) => {
      if (typeof input !== "string" || !path.isAbsolute(input)) throw new Error("This clip has no media file to process.");
      if (!steps.length || steps.some((s) => !A.TASKS.includes(s.type))) throw new Error("Nothing to process.");
      const stat = await fsp.stat(input);
      const key = crypto.createHash("sha1").update(JSON.stringify([input, stat.size, stat.mtimeMs, startUs, durationUs, steps])).digest("hex").slice(0, 20);
      await fsp.mkdir(directory, { recursive: true });
      const output = path.join(directory, `${key}.mp4`);
      if (await fsp.stat(output).then((s) => s.size > 0, () => false)) return describe(output);
      const { encoder, vidstab } = await capabilities();
      const temp = await fsp.mkdtemp(path.join(directory, "job-"));
      try {
        let source = { input, startUs, durationUs };
        for (let i = 0; i < steps.length; i += 1) {
          const out = path.join(temp, `step-${i}.mp4`);
          const stage = STAGES[steps[i].type];
          let last = -1;
          const report = (p) => {
            const progress = Math.min(0.999, (i + p) / steps.length);
            if (progress - last < 0.005) return;
            last = progress;
            onProgress({ jobId, progress, stage });
          };
          report(0);
          await step(steps[i], source, out, { signal, report, temp, encoder, vidstab });
          source = { input: out, startUs: 0, durationUs: 0 };
        }
        await fsp.rename(source.input, output);
        onProgress({ jobId, progress: 1, stage: "Done" });
        return describe(output);
      } finally {
        await fsp.rm(temp, { recursive: true, force: true });
      }
    });
  }

  // Gray frames of a range for the tracker: { width, height, count, fps, data }.
  function frames(options = {}, onProgress = () => {}) {
    const { jobId = crypto.randomUUID(), input, startUs = 0, durationUs = 0, width = 320 } = options;
    return withJob(jobId, async (signal) => {
      if (typeof input !== "string" || !path.isAbsolute(input)) throw new Error("This clip has no media file to track.");
      const media = await probeFile(input);
      const length = durationUs || Math.max(0, media.duration - startUs);
      let fps = Math.min(Math.max(1, options.fps || 15), media.fps || 30);
      if ((length / US) * fps > MAX_TRACK_FRAMES) fps = MAX_TRACK_FRAMES / (length / US);
      const w = Math.round(Math.min(width, media.width || width) / 2) * 2;
      const h = Math.max(2, Math.round((w * media.height) / media.width / 2) * 2);
      const expected = Math.max(1, Math.ceil((length / US) * fps)) * w * h;
      const chunks = [];
      let got = 0;
      let last = 0;
      await ffmpeg(A.grayFramesArgs({ input, startUs, durationUs: length, fps: Number(fps.toFixed(4)), width: w, height: h }), signal, (chunk) => {
        chunks.push(chunk);
        got += chunk.length;
        const progress = Math.min(1, got / expected);
        if (progress - last >= 0.02) {
          last = progress;
          onProgress({ jobId, progress, stage: "Reading frames" });
        }
      });
      const data = Buffer.concat(chunks);
      const count = Math.floor(data.length / (w * h));
      if (!count) throw new Error("No frames could be read from this clip.");
      return { width: w, height: h, count, fps: Number(fps.toFixed(4)), data: data.subarray(0, count * w * h) };
    });
  }

  function cancel(jobId) {
    jobs.get(jobId)?.abort();
    return { ok: true };
  }

  return { capabilities, process, frames, cancel };
}

function register(ipcMain, ctx) {
  const tools = createVideoTools({ ffmpegPath: ctx.ffmpegPath, directory: path.join(ctx.app.getPath("userData"), "processed") });
  const report = (event) => (payload) => {
    if (!event.sender.isDestroyed()) event.sender.send("videotools:progress", payload);
  };
  ipcMain.handle("videotools:capabilities", () => tools.capabilities());
  ipcMain.handle("videotools:process", (event, options) => tools.process(options, report(event)));
  ipcMain.handle("videotools:frames", (event, options) => tools.frames(options, report(event)));
  ipcMain.handle("videotools:cancel", (_event, jobId) => tools.cancel(jobId));
}

module.exports = { register, createVideoTools, progressReader };
