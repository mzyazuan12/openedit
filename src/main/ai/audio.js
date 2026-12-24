"use strict";
// Clip audio processing in the main process (ffmpeg child processes):
// denoise, enhance, two-pass loudness normalisation, and the basic mid/side
// fallback for separation when the HT-Demucs model cannot be used.

const { ffmpegPath } = require("../bins");
const { spawnProcess, secArg, US, f32 } = require("./util");
const ff = require("./ffargs");

const BASE = ["-hide_banner", "-nostdin", "-y"];

// Level (dBFS) of the quietest parts of a signal: the 10th percentile of
// 50 ms RMS windows. In speech this is the room/background noise between
// words. Returns null for digital silence.
function noiseFloorDb(samples, sampleRate, { window = 0.05, percentile = 0.1 } = {}) {
  const n = Math.max(1, Math.round(window * sampleRate));
  const levels = [];
  for (let i = 0; i + n <= samples.length; i += n) {
    let e = 0;
    for (let k = i; k < i + n; k += 1) e += samples[k] * samples[k];
    const rms = Math.sqrt(e / n);
    if (rms > 1e-6) levels.push(20 * Math.log10(rms));
  }
  if (!levels.length) return null;
  levels.sort((a, b) => a - b);
  return levels[Math.min(levels.length - 1, Math.floor(levels.length * percentile))];
}

async function measureNoiseFloor({ path: file, start, duration }) {
  const { stdout } = await spawnProcess(ffmpegPath, ff.decodeAudioArgs({ path: file, start, duration, sampleRate: 16000, channels: 1 }));
  return noiseFloorDb(f32(stdout), 16000);
}

function inputArgs(file, start, duration) {
  return ff.rangeInput(file, start, duration);
}

// Measures integrated loudness etc. after `pre` filters (loudnorm pass 1).
async function measureLoudness({ path: file, start, duration, pre = null, target, truePeak }) {
  const af = [pre, ff.loudnormMeasureFilter(target, truePeak)].filter(Boolean).join(",");
  const { stderr } = await spawnProcess(ffmpegPath, [...BASE, "-v", "info", ...inputArgs(file, start, duration), "-map", "0:a:0", "-vn", "-af", af, "-f", "null", "-"]);
  return ff.parseLoudnormJson(stderr);
}

async function render({ path: file, start, duration, af, output, channels, filterComplex = null }) {
  const args = [...BASE, "-v", "error", ...inputArgs(file, start, duration)];
  if (filterComplex) args.push("-filter_complex", filterComplex, "-map", "[out]");
  else args.push("-map", "0:a:0", "-vn", "-af", af);
  if (duration > 0) args.push("-t", secArg(duration / US));
  args.push(...ff.wavOutputArgs(output, channels));
  await spawnProcess(ffmpegPath, args);
}

function tooQuiet(measured) {
  const i = Number(measured.input_i);
  return !Number.isFinite(i) || i < -70;
}

async function normalize({ path: file, start, duration, output, channels, target, truePeak = -1, pre = null }) {
  const lufs = ff.loudnessTarget(target);
  const measured = await measureLoudness({ path: file, start, duration, pre, target: lufs, truePeak });
  if (tooQuiet(measured)) {
    const e = new Error("This clip is too quiet to normalize.");
    e.code = "TOO_QUIET";
    throw e;
  }
  const af = [pre, ff.loudnormApplyFilter(lufs, measured, truePeak)].filter(Boolean).join(",");
  await render({ path: file, start, duration, af, output, channels });
  return { target: lufs, measured: Number(measured.input_i) };
}

async function denoise({ path: file, start, duration, output, channels, strength }) {
  const noiseDb = await measureNoiseFloor({ path: file, start, duration });
  await render({ path: file, start, duration, af: ff.denoiseFilter(strength, noiseDb), output, channels });
  return { strength: ff.denoiseAmount(strength), noiseFloor: noiseDb == null ? null : Math.round(noiseDb * 10) / 10 };
}

async function enhance({ path: file, start, duration, output, channels, intensity = 60, target = -16, truePeak = -1 }) {
  const pre = ff.enhanceFilter(intensity, await measureNoiseFloor({ path: file, start, duration }));
  try {
    return { ...(await normalize({ path: file, start, duration, output, channels, target, truePeak, pre })), intensity };
  } catch (e) {
    if (e.code !== "TOO_QUIET") throw e;
    await render({ path: file, start, duration, af: pre, output, channels });
    return { intensity };
  }
}

// Spectral-free fallback: the centre (mid) channel carries most lead vocals.
// "vocals" = mid band-limited to the voice range with the side removed;
// "instrumental" = side (L-R, removes centred voice) plus the mid's bass.
// Mono sources have no side, so the instrumental fallback cannot work there.
function basicSeparationGraph(stem) {
  if (stem === "vocals") return "[0:a:0]aformat=channel_layouts=stereo,pan=mono|c0=0.5*c0+0.5*c1,highpass=f=120,lowpass=f=8000,pan=stereo|c0=c0|c1=c0[out]";
  return "[0:a:0]aformat=channel_layouts=stereo,asplit=2[a][b];[a]pan=stereo|c0=0.5*c0-0.5*c1|c1=0.5*c1-0.5*c0[side];[b]pan=mono|c0=0.5*c0+0.5*c1,lowpass=f=140,pan=stereo|c0=c0|c1=c0[bass];[side][bass]amix=inputs=2:normalize=0[out]";
}

async function basicSeparation({ path: file, start, duration, output, stem }) {
  await render({ path: file, start, duration, filterComplex: basicSeparationGraph(stem), output, channels: 2 });
}

module.exports = { noiseFloorDb, measureNoiseFloor, measureLoudness, normalize, denoise, enhance, basicSeparation, basicSeparationGraph, render };
