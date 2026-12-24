"use strict";
// FFmpeg argument builders for the video tools (stabilize, smooth slow-mo,
// frame interpolation, reverse, deflicker, denoise, enhance, still / frame
// extraction). Pure functions: no I/O, covered by test/videotools-main.test.js.
// Times are integer microseconds unless the name says otherwise.

const US = 1_000_000;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

function sec(us) {
  return Math.max(0, us / US).toFixed(6).replace(/\.?0+$/, "") || "0";
}

const BASE = ["-hide_banner", "-nostdin", "-v", "error", "-y"];
const PROGRESS = ["-progress", "pipe:1", "-nostats"];

// yuv420p needs even dimensions.
const EVEN = "crop=trunc(iw/2)*2:trunc(ih/2)*2";

// Escapes a value inside an ffmpeg filter option (file names).
function filterValue(value) {
  return String(value).replace(/\\/g, "/").replace(/([:'\[\],;=])/g, "\\$1");
}

// Reads [startUs, startUs + durationUs) of a file.
function rangeInput(file, startUs = 0, durationUs = 0) {
  const args = [];
  if (startUs > 0) args.push("-ss", sec(startUs));
  if (durationUs > 0) args.push("-t", sec(durationUs));
  args.push("-i", file);
  return args;
}

// H.264 in MP4 is what Chromium plays everywhere. `encoder` comes from the
// bundled ffmpeg (libx264, else the macOS hardware encoder, else mpeg4).
function videoCodecArgs(encoder = "libx264", quality = "high") {
  if (encoder === "libx264") return ["-c:v", "libx264", "-preset", quality === "fast" ? "veryfast" : "medium", "-crf", quality === "fast" ? "21" : "17", "-pix_fmt", "yuv420p"];
  if (encoder === "h264_videotoolbox") return ["-c:v", "h264_videotoolbox", "-b:v", "24M", "-pix_fmt", "yuv420p"];
  return ["-c:v", "mpeg4", "-q:v", "2", "-pix_fmt", "yuv420p"];
}

function audioCodecArgs(hasAudio) {
  return hasAudio ? ["-c:a", "aac", "-b:a", "192k"] : ["-an"];
}

function outputArgs(output) {
  return ["-movflags", "+faststart", output];
}

// ---------------------------------------------------------------- stabilize
// CapCut's three levels. ids match segment.stabilize in the project model.
const STABILIZE_LEVELS = {
  1: { id: "minimum-cut", label: "Minimum cut", detect: { shakiness: 4, accuracy: 9 }, transform: { smoothing: 8, zoom: 0, optzoom: 0, crop: "keep" }, deshake: { rx: 12, ry: 12, edge: "mirror" } },
  2: { id: "recommended", label: "Recommended", detect: { shakiness: 6, accuracy: 15 }, transform: { smoothing: 20, zoom: 0, optzoom: 1, zoomspeed: 0.25, crop: "black" }, deshake: { rx: 24, ry: 24, edge: "mirror" } },
  3: { id: "most-stable", label: "Most stable", detect: { shakiness: 8, accuracy: 15 }, transform: { smoothing: 45, zoom: 0, optzoom: 2, zoomspeed: 0.3, crop: "black" }, deshake: { rx: 64, ry: 64, edge: "clamp" } },
};

function stabilizeLevel(level) {
  if (typeof level === "string") {
    const hit = Object.keys(STABILIZE_LEVELS).find((k) => STABILIZE_LEVELS[k].id === level);
    if (hit) return Number(hit);
    if (Number.isFinite(Number(level))) level = Number(level);
  }
  return STABILIZE_LEVELS[level] ? Number(level) : 2;
}

// Pass 1: motion analysis into a .trf file.
function stabilizeDetectArgs({ input, startUs = 0, durationUs = 0, trf, level = 2 }) {
  const d = STABILIZE_LEVELS[stabilizeLevel(level)].detect;
  return [...BASE, ...PROGRESS, ...rangeInput(input, startUs, durationUs), "-an", "-vf", `vidstabdetect=stepsize=6:shakiness=${d.shakiness}:accuracy=${d.accuracy}:result=${filterValue(trf)}`, "-f", "null", "-"];
}

// Pass 2: apply the smoothed camera path.
function stabilizeTransformArgs({ input, startUs = 0, durationUs = 0, trf, output, level = 2, encoder, hasAudio = true }) {
  const t = STABILIZE_LEVELS[stabilizeLevel(level)].transform;
  const parts = [`vidstabtransform=input=${filterValue(trf)}:smoothing=${t.smoothing}:zoom=${t.zoom}:optzoom=${t.optzoom}`];
  if (t.zoomspeed != null) parts[0] += `:zoomspeed=${t.zoomspeed}`;
  parts[0] += `:crop=${t.crop}:interpol=bicubic:relative=1`;
  parts.push("unsharp=5:5:0.6:3:3:0.3", EVEN);
  return [...BASE, ...PROGRESS, ...rangeInput(input, startUs, durationUs), "-vf", parts.join(","), ...videoCodecArgs(encoder), ...audioCodecArgs(hasAudio), ...outputArgs(output)];
}

// Single pass fallback when the bundled ffmpeg has no libvidstab.
function deshakeArgs({ input, startUs = 0, durationUs = 0, output, level = 2, encoder, hasAudio = true }) {
  const d = STABILIZE_LEVELS[stabilizeLevel(level)].deshake;
  const filter = `deshake=rx=${d.rx}:ry=${d.ry}:edge=${d.edge}:blocksize=8:contrast=125:search=0`;
  return [...BASE, ...PROGRESS, ...rangeInput(input, startUs, durationUs), "-vf", `${filter},${EVEN}`, ...videoCodecArgs(encoder), ...audioCodecArgs(hasAudio), ...outputArgs(output)];
}

// ---------------------------------------------------------------- interpolation
const INTERPOLATION_MODES = {
  // optical flow (motion compensated, bidirectional motion estimation)
  high: "mi_mode=mci:mc_mode=aobmc:me_mode=bidir:me=epzs:vsbmc=1",
  // optical flow, cheaper search
  fast: "mi_mode=mci:mc_mode=obmc:me_mode=bilat:me=hexbs:vsbmc=0",
  // frame blending (CapCut's fallback when optical flow is off)
  blend: "mi_mode=blend",
};

const MAX_INTERPOLATED_FPS = 120;

// Output frame rate that makes a clip played at `speed` (< 1) show a distinct
// frame every display frame: srcFps / speed, rounded up to a common rate.
function slowMoFps(srcFps, speed) {
  const source = clamp(num(srcFps, 30) || 30, 1, 240);
  const s = clamp(num(speed, 1) || 1, 0.01, 1);
  const wanted = source / s;
  const common = [24, 25, 30, 48, 50, 60, 90, 100, 120];
  const hit = common.find((f) => f >= wanted - 0.01);
  return clamp(hit || MAX_INTERPOLATED_FPS, source, MAX_INTERPOLATED_FPS);
}

function interpolateArgs({ input, startUs = 0, durationUs = 0, output, fps, mode = "high", workHeight = 0, encoder, hasAudio = true }) {
  const target = clamp(Math.round(num(fps, 60)), 2, 240);
  const options = INTERPOLATION_MODES[mode] || INTERPOLATION_MODES.high;
  const filters = [];
  if (workHeight > 0) filters.push(`scale=-2:${Math.round(workHeight / 2) * 2}:flags=lanczos`);
  filters.push(EVEN, `minterpolate=fps=${target}:${options}:scd=fdiff`);
  return [...BASE, ...PROGRESS, ...rangeInput(input, startUs, durationUs), "-vf", filters.join(","), ...videoCodecArgs(encoder, "fast"), ...audioCodecArgs(hasAudio), ...outputArgs(output)];
}

// ---------------------------------------------------------------- reverse
// ffmpeg's `reverse` filter holds every frame of its input in memory, so long
// clips are reversed in frame-aligned chunks that are concatenated back to
// front. Returns [{ index, startFrame, frames }] in source order.
function reverseChunkPlan({ durationUs, width, height, fps, budgetBytes = 600 * 1024 * 1024 }) {
  const rate = clamp(num(fps, 30) || 30, 1, 240);
  const total = Math.max(1, Math.floor((durationUs / US) * rate + 1e-6));
  const frameBytes = Math.max(1, Math.round(Math.max(2, width) * Math.max(2, height) * 1.5));
  const perChunk = clamp(Math.floor(budgetBytes / frameBytes), 1, Math.round(rate * 30));
  const chunks = [];
  for (let start = 0, i = 0; start < total; start += perChunk, i += 1) chunks.push({ index: i, startFrame: start, frames: Math.min(perChunk, total - start) });
  return chunks;
}

// One chunk: frames [startFrame, startFrame + frames) of the range, reversed,
// video only. The half-frame offset keeps neighbouring chunks from sharing or
// dropping a frame at their boundary. The input is limited and trimmed before
// `reverse`, which buffers everything that reaches it.
function reverseChunkArgs({ input, startUs = 0, fps, chunk, output, encoder }) {
  const rate = clamp(num(fps, 30) || 30, 1, 240);
  const from = startUs / US + (chunk.startFrame - 0.5) / rate;
  const args = [...BASE, ...PROGRESS];
  if (from > 0) args.push("-ss", from.toFixed(6));
  args.push("-t", ((chunk.frames + 2) / rate).toFixed(6), "-i", input, "-an");
  args.push("-vf", `fps=${rate},trim=end_frame=${chunk.frames},setpts=PTS-STARTPTS,reverse,${EVEN}`, ...videoCodecArgs(encoder, "fast"), "-movflags", "+faststart", output);
  return args;
}

// The whole range's sound, reversed, as float WAV (audio is small compared with video).
function reverseAudioArgs({ input, startUs = 0, durationUs = 0, output }) {
  return [...BASE, ...rangeInput(input, startUs, durationUs), "-vn", "-af", "areverse", "-c:a", "pcm_s16le", output];
}

// Joins reversed chunks (listed last-to-first in `listFile`) with the sound.
function reverseConcatArgs({ listFile, audio = null, output }) {
  const args = [...BASE, "-f", "concat", "-safe", "0", "-i", listFile];
  if (audio) args.push("-i", audio);
  args.push("-map", "0:v:0");
  if (audio) args.push("-map", "1:a:0", "-c:a", "aac", "-b:a", "192k", "-shortest");
  args.push("-c:v", "copy", ...outputArgs(output));
  return args;
}

function concatList(files) {
  return files.map((f) => `file '${String(f).replace(/'/g, "'\\''")}'`).join("\n") + "\n";
}

// ---------------------------------------------------------------- filters
// "Remove flickers": temporal luminance averaging.
const DEFLICKER_LEVELS = { low: 5, medium: 10, high: 20 };

// "flashlight" evens out sudden flashes; "timelapse" averages brightness over
// a longer window to remove slow exposure hunting.
function deflickerArgs({ input, startUs = 0, durationUs = 0, output, strength = "medium", mode = "flashlight", encoder, hasAudio = true }) {
  const window = DEFLICKER_LEVELS[strength] || clamp(Math.round(num(strength, 10)), 2, 129);
  const size = mode === "timelapse" ? Math.min(129, window * 3) : window;
  const average = mode === "timelapse" ? "am" : "pm";
  return [...BASE, ...PROGRESS, ...rangeInput(input, startUs, durationUs), "-vf", `deflicker=size=${size}:mode=${average},${EVEN}`, ...videoCodecArgs(encoder, "fast"), ...audioCodecArgs(hasAudio), ...outputArgs(output)];
}

// "Reduce image noise": hqdn3d (fast) or non-local means (high quality).
const DENOISE_LEVELS = {
  hqdn3d: { low: "hqdn3d=2:1.5:3:2.5", medium: "hqdn3d=4:3:6:4.5", high: "hqdn3d=8:6:10:8" },
  nlmeans: { low: "nlmeans=s=1.5:p=5:r=11", medium: "nlmeans=s=3:p=5:r=11", high: "nlmeans=s=6:p=5:r=15" },
};

function denoiseArgs({ input, startUs = 0, durationUs = 0, output, level = "medium", method = "hqdn3d", encoder, hasAudio = true }) {
  const table = DENOISE_LEVELS[method] || DENOISE_LEVELS.hqdn3d;
  const filter = table[level] || table.medium;
  return [...BASE, ...PROGRESS, ...rangeInput(input, startUs, durationUs), "-vf", `${filter},${EVEN}`, ...videoCodecArgs(encoder, "fast"), ...audioCodecArgs(hasAudio), ...outputArgs(output)];
}

// "Enhance quality" / super resolution. Not machine learning: a Lanczos
// upscale with light denoise, unsharp masking and contrast adaptive sharpen.
const ENHANCE_TARGETS = { "1080p": 1080, "1440p": 1440, "4k": 2160 };
const ENHANCE_MAX_SECONDS = 30; // CapCut limits super resolution to 30 s per clip

// Even output size with the same aspect ratio and the short side raised to
// `target` ("source" keeps the size).
function enhanceSize(width, height, target = "4k") {
  const side = target === "source" ? 0 : ENHANCE_TARGETS[String(target).toLowerCase()] || clamp(num(target, 2160), 360, 4320);
  const w = Math.max(2, num(width, 1920));
  const h = Math.max(2, num(height, 1080));
  const short = Math.min(w, h);
  const factor = Math.max(1, side / short);
  const even = (v) => Math.max(2, Math.round(v / 2) * 2);
  return { width: even(w * factor), height: even(h * factor), factor: +factor.toFixed(4) };
}

function enhanceArgs({ input, startUs = 0, durationUs = 0, output, width, height, target = "4k", sharpness = 50, denoise = true, encoder, hasAudio = true }) {
  const size = enhanceSize(width, height, target);
  const amount = clamp(num(sharpness, 50), 0, 100) / 100;
  const filters = [];
  if (denoise) filters.push("hqdn3d=1.5:1.2:3:2.5");
  filters.push(`scale=${size.width}:${size.height}:flags=lanczos+accurate_rnd+full_chroma_int`);
  if (amount > 0) {
    filters.push(`unsharp=5:5:${(0.2 + amount * 1.0).toFixed(2)}:5:5:0`);
    filters.push(`cas=strength=${(amount * 0.5).toFixed(2)}`);
  }
  return [...BASE, ...PROGRESS, ...rangeInput(input, startUs, durationUs), "-vf", filters.join(","), ...videoCodecArgs(encoder), ...audioCodecArgs(hasAudio), ...outputArgs(output)];
}

// ---------------------------------------------------------------- frames for the tracker
// Gray frames at a fixed rate and width, raw on stdout (width x height bytes each).
function grayFramesArgs({ input, startUs = 0, durationUs = 0, fps = 15, width = 320, height }) {
  const w = Math.max(16, Math.round(width / 2) * 2);
  return [...BASE, ...rangeInput(input, startUs, durationUs), "-an", "-vf", `fps=${fps},scale=${w}:${height ? Math.max(2, Math.round(height)) : -2}:flags=bilinear,format=gray`, "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"];
}

// One JPEG still at a source time (for the tracking box editor).
function stillArgs({ input, atUs = 0, width = 960, output }) {
  return [...BASE, "-ss", sec(atUs), "-i", input, "-frames:v", "1", "-vf", `scale='min(${Math.round(width)},iw)':-2`, "-q:v", "3", output];
}

// Steps run in this order whatever order they were asked in.
const TASKS = ["deflicker", "denoise", "stabilize", "reverse", "slowmo", "interpolate", "enhance"];

module.exports = {
  STABILIZE_LEVELS,
  stabilizeLevel,
  stabilizeDetectArgs,
  stabilizeTransformArgs,
  deshakeArgs,
  INTERPOLATION_MODES,
  MAX_INTERPOLATED_FPS,
  slowMoFps,
  interpolateArgs,
  reverseChunkPlan,
  reverseChunkArgs,
  reverseAudioArgs,
  reverseConcatArgs,
  concatList,
  DEFLICKER_LEVELS,
  deflickerArgs,
  DENOISE_LEVELS,
  denoiseArgs,
  ENHANCE_TARGETS,
  ENHANCE_MAX_SECONDS,
  enhanceSize,
  enhanceArgs,
  grayFramesArgs,
  stillArgs,
  TASKS,
  US,
  sec,
  filterValue,
  videoCodecArgs,
  audioCodecArgs,
  rangeInput,
};
