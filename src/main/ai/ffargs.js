"use strict";
// FFmpeg argument builders for the AI services. Pure functions (tested).
// Times in these helpers are microseconds unless the name says otherwise.

const { US, clamp, secArg } = require("./util");

const BASE = ["-hide_banner", "-nostdin", "-v", "error"];

// atempo accepts 0.5..100 per instance; chain for slower speeds.
function atempoChain(speed) {
  let s = Number(speed) || 1;
  if (Math.abs(s - 1) < 1e-6) return [];
  s = clamp(s, 0.01, 100);
  const out = [];
  while (s < 0.5) {
    out.push("atempo=0.5");
    s /= 0.5;
  }
  out.push(`atempo=${+s.toFixed(6)}`);
  return out;
}

// Input options that read only [start, start + duration) of a file.
function rangeInput(file, startUs, durationUs) {
  const args = [];
  if (startUs > 0) args.push("-ss", secArg(startUs / US));
  if (durationUs > 0) args.push("-t", secArg(durationUs / US));
  args.push("-i", file);
  return args;
}

// Mixes timeline segments to one mono WAV. Each segment is placed at
// (start - origin) on the output; its media is read from sourceStart for
// duration * speed and time-stretched to the timeline duration.
// segments: [{ path, start, duration, sourceStart, speed, reverse }]
function mixArgs(segments, { output, sampleRate = 16000, origin = 0, totalUs } = {}) {
  if (!segments.length) throw new Error("mixArgs needs at least one segment");
  const args = [...BASE, "-y"];
  const chains = [];
  segments.forEach((seg, i) => {
    const speed = Number(seg.speed) > 0 ? Number(seg.speed) : 1;
    const span = Math.round(seg.duration * speed);
    args.push(...rangeInput(seg.path, Math.max(0, seg.sourceStart || 0), span));
    const delaySamples = Math.max(0, Math.round(((seg.start - origin) / US) * sampleRate));
    const filters = [];
    if (seg.reverse) filters.push("areverse");
    filters.push(...atempoChain(speed));
    filters.push(`aresample=${sampleRate}`, "aformat=sample_fmts=fltp:channel_layouts=mono");
    if (delaySamples > 0) filters.push(`adelay=${delaySamples}S:all=1`);
    chains.push(`[${i}:a:0]${filters.join(",")}[a${i}]`);
  });
  const n = segments.length;
  const graph = n === 1 ? `${chains[0]};[a0]anull[mix]` : `${chains.join(";")};${segments.map((_, i) => `[a${i}]`).join("")}amix=inputs=${n}:duration=longest:dropout_transition=0:normalize=0[mix]`;
  args.push("-filter_complex", graph, "-map", "[mix]", "-ac", "1", "-ar", String(sampleRate), "-c:a", "pcm_s16le");
  if (totalUs > 0) args.push("-t", secArg(totalUs / US));
  args.push("-f", "wav", output);
  return args;
}

// Decodes one audio range to raw float32 PCM on stdout (or a file).
function decodeAudioArgs({ path: file, start = 0, duration = 0, sampleRate = 44100, channels = 1, output = "pipe:1", format = "f32le" }) {
  return [...BASE, "-y", ...rangeInput(file, start, duration), "-map", "0:a:0", "-vn", "-ac", String(channels), "-ar", String(sampleRate), "-f", format, output];
}

// Even dimensions no larger than maxLong on the long side.
function workSize(width, height, maxLong = 1920) {
  const s = Math.min(1, maxLong / Math.max(width, height));
  const even = (v) => Math.max(2, Math.round((v * s) / 2) * 2);
  return { width: even(width), height: even(height) };
}

// Decodes video (or an image) to raw RGBA frames on stdout at a fixed rate.
// `frames` caps the count so a range always yields round(duration * fps) frames.
function decodeFramesArgs({ path: file, start = 0, duration = 0, fps, width, height, image = false, pixFmt = "rgba", frames = 0 }) {
  const args = [...BASE];
  if (image) args.push("-i", file, "-frames:v", "1");
  else args.push(...rangeInput(file, start, duration));
  const vf = [];
  if (!image && fps) vf.push(`fps=${+Number(fps).toFixed(6)}`);
  vf.push(`scale=${width}:${height}:flags=bicubic`, `format=${pixFmt}`);
  args.push("-map", "0:v:0", "-an", "-sn", "-vf", vf.join(","));
  if (!image && frames > 0) args.push("-frames:v", String(frames));
  args.push("-f", "rawvideo", "-pix_fmt", pixFmt, "pipe:1");
  return args;
}

// Encodes raw RGBA frames from stdin to WebM VP9 with alpha. When audio is
// given ({ path, start, duration }) that range of the source's sound is kept.
function encodeAlphaWebmArgs({ width, height, fps, output, audio = null, durationUs = 0, crf = 30 }) {
  const args = [...BASE, "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-framerate", String(+Number(fps).toFixed(6)), "-i", "pipe:0"];
  if (audio) args.push(...rangeInput(audio.path, audio.start, audio.duration));
  args.push("-map", "0:v:0");
  if (audio) args.push("-map", "1:a:0?");
  args.push(
    "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", String(crf),
    "-deadline", "realtime", "-cpu-used", "5", "-row-mt", "1", "-auto-alt-ref", "0", "-lag-in-frames", "0",
    "-metadata:s:v:0", "alpha_mode=1"
  );
  if (audio) args.push("-c:a", "libopus", "-b:a", "160k");
  if (durationUs > 0) args.push("-t", secArg(durationUs / US));
  args.push("-f", "webm", output);
  return args;
}

function encodePngArgs({ width, height, output }) {
  return [...BASE, "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-i", "pipe:0", "-frames:v", "1", "-c:v", "png", "-pix_fmt", "rgba", "-f", "image2", output];
}

// Noise reduction strength: "low" | "medium" | "high" or a 0..1 amount
// (the reference stores a 0..1 denoise rate). Returns an ffmpeg filter chain.
const DENOISE_LEVELS = { low: 0.35, medium: 0.6, high: 0.9 };
function denoiseAmount(strength) {
  if (typeof strength === "string" && strength in DENOISE_LEVELS) return DENOISE_LEVELS[strength];
  const n = Number(strength);
  return Number.isFinite(n) ? clamp(n, 0, 1) : DENOISE_LEVELS.medium;
}
// afftdn works best when told where the noise floor is: `noiseDb` is the
// measured level of the quietest parts of the clip (see audio.noiseFloorDb).
// The floor handed to afftdn sits a few dB above it (more for stronger
// settings), and the reduction depth grows with the amount.
function afftdnFor(amount, noiseDb) {
  const floor = Number.isFinite(noiseDb) ? clamp(Math.round(noiseDb + 1 + amount * 9), -80, -20) : -50;
  const nr = +(8 + amount * 32).toFixed(1);
  return `afftdn=nr=${nr}:nf=${floor}:tn=1`;
}

function denoiseFilter(strength = "medium", noiseDb = null) {
  return ["highpass=f=60", afftdnFor(denoiseAmount(strength), noiseDb)].join(",");
}

// Voice enhancement: rumble cut, denoise, de-mud, presence and air EQ,
// compression and a de-esser. intensity 0..100 (reference range).
function enhanceFilter(intensity = 60, noiseDb = null) {
  const k = clamp(Number(intensity) || 0, 0, 100) / 100;
  return [
    "highpass=f=80",
    afftdnFor(0.3 + k * 0.4, noiseDb),
    `equalizer=f=250:t=q:w=1.1:g=${-(1 + k * 3).toFixed(1)}`,
    `equalizer=f=3200:t=q:w=0.9:g=${(1 + k * 3.5).toFixed(1)}`,
    `treble=g=${(0.5 + k * 2.5).toFixed(1)}:f=9000`,
    `acompressor=threshold=-${(16 + k * 8).toFixed(0)}dB:ratio=${(2 + k * 2).toFixed(1)}:attack=8:release=120:knee=4:makeup=1`,
    `deesser=i=${(0.2 + k * 0.3).toFixed(2)}`,
  ].join(",");
}

// Loudness targets (reference presets): default -23, YouTube -14, TikTok -12 LUFS.
const LOUDNESS_PRESETS = { default: -23, youtube: -14, tiktok: -12 };
function loudnessTarget(target) {
  if (typeof target === "string" && target.toLowerCase() in LOUDNESS_PRESETS) return LOUDNESS_PRESETS[target.toLowerCase()];
  const n = Number(target);
  return Number.isFinite(n) && target !== null && target !== "" ? clamp(n, -70, 0) : LOUDNESS_PRESETS.default;
}

function loudnormMeasureFilter(target, truePeak = -1) {
  return `loudnorm=I=${target}:TP=${truePeak}:LRA=11:print_format=json`;
}

// Second pass: static (linear) gain from the measured values; loudnorm only
// falls back to dynamic mode if the true-peak ceiling would be exceeded.
function loudnormApplyFilter(target, measured, truePeak = -1) {
  const lra = clamp(Math.ceil(Number(measured.input_lra) + 1) || 11, 7, 50);
  return [
    `loudnorm=I=${target}:TP=${truePeak}:LRA=${lra}`,
    `measured_I=${measured.input_i}`,
    `measured_TP=${measured.input_tp}`,
    `measured_LRA=${measured.input_lra}`,
    `measured_thresh=${measured.input_thresh}`,
    `offset=${measured.target_offset}`,
    "linear=true:print_format=summary",
  ].join(":");
}

// The JSON block loudnorm prints at the end of stderr.
function parseLoudnormJson(stderr) {
  const text = String(stderr || "");
  const end = text.lastIndexOf("}");
  const start = text.lastIndexOf("{", end);
  if (start < 0 || end < 0) throw new Error("Could not measure loudness");
  return JSON.parse(text.slice(start, end + 1));
}

// Integrated loudness / true peak / LRA from the ebur128 filter summary.
function ebur128Args(file) {
  return ["-hide_banner", "-nostdin", "-v", "info", "-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"];
}
function parseEbur128(stderr) {
  const text = String(stderr || "");
  const summary = text.slice(text.lastIndexOf("Summary:"));
  const num = (re) => {
    const m = re.exec(summary);
    return m ? Number(m[1]) : null;
  };
  return { integrated: num(/I:\s*(-?[\d.]+|-inf)\s*LUFS/), lra: num(/LRA:\s*(-?[\d.]+)\s*LU/), truePeak: num(/Peak:\s*(-?[\d.]+|-inf)\s*dBFS/) };
}

// Final audio output for processed clips: 48 kHz 16-bit WAV.
function wavOutputArgs(output, channels = 2) {
  return ["-ar", "48000", "-ac", String(clamp(channels || 2, 1, 2)), "-c:a", "pcm_s16le", "-f", "wav", output];
}

// Voice recording (WebM/Opus from MediaRecorder) → AAC in M4A.
function recordingArgs(input, output) {
  return [...BASE, "-y", "-i", input, "-map", "0:a:0", "-vn", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", "-f", "ipod", output];
}

module.exports = {
  atempoChain,
  rangeInput,
  mixArgs,
  decodeAudioArgs,
  workSize,
  decodeFramesArgs,
  encodeAlphaWebmArgs,
  encodePngArgs,
  DENOISE_LEVELS,
  denoiseAmount,
  denoiseFilter,
  enhanceFilter,
  LOUDNESS_PRESETS,
  loudnessTarget,
  loudnormMeasureFilter,
  loudnormApplyFilter,
  parseLoudnormJson,
  ebur128Args,
  parseEbur128,
  wavOutputArgs,
  recordingArgs,
};
