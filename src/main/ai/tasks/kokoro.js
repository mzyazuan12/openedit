"use strict";
// Kokoro-82M text to speech (worker side). The text arrives already split into
// sentence-sized chunks; each is synthesised, its edge silence trimmed, and the
// chunks are joined with short pauses into one 24 kHz mono WAV.

const fs = require("node:fs");
const path = require("node:path");
const { transformers, downloadProgress, loadWithRetry } = require("./hf");
const { encodeWav } = require("../util");
const { HF_MODELS } = require("../models");

let loading = null;

function load(config, progress) {
  if (!loading) {
    const spec = HF_MODELS.kokoro;
    const callback = downloadProgress(config, spec.id, spec.label, progress);
    transformers(config);
    const { KokoroTTS } = require("kokoro-js");
    loading = loadWithRetry(config, spec.id, () => KokoroTTS.from_pretrained(spec.id, { dtype: spec.dtype, device: "cpu", progress_callback: callback })).catch((e) => {
      loading = null;
      throw e;
    });
  }
  return loading;
}

// Trims leading/trailing near-silence, keeping a few ms so soft consonants stay.
function trimSilence(samples, sampleRate, threshold = 0.004, keep = 0.03) {
  let a = 0;
  let b = samples.length - 1;
  while (a < b && Math.abs(samples[a]) < threshold) a += 1;
  while (b > a && Math.abs(samples[b]) < threshold) b -= 1;
  const pad = Math.round(keep * sampleRate);
  return samples.subarray(Math.max(0, a - pad), Math.min(samples.length, b + 1 + pad));
}

module.exports = async function kokoro({ chunks, voice, speed = 1, output }, { progress, config }) {
  const tts = await load(config, progress);
  const sampleRate = 24000;
  const parts = [];
  let total = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    progress({ progress: i / chunks.length, message: `Generating voice (${i + 1} of ${chunks.length})` });
    const { text, pause = 0 } = chunks[i];
    const audio = await tts.generate(text, { voice, speed });
    const trimmed = trimSilence(audio.audio, audio.sampling_rate || sampleRate);
    parts.push(trimmed);
    total += trimmed.length;
    const gap = Math.round((i < chunks.length - 1 ? pause : 0) * sampleRate);
    if (gap > 0) {
      parts.push(new Float32Array(gap));
      total += gap;
    }
  }
  // Short silent head and tail so the clip does not start or stop abruptly.
  const edge = Math.round(0.05 * sampleRate);
  const out = new Float32Array(total + 2 * edge);
  let at = edge;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const tmp = `${output}.tmp`;
  fs.writeFileSync(tmp, encodeWav(out, sampleRate, 1));
  fs.renameSync(tmp, output);
  progress({ progress: 1, message: "Voice ready" });
  return { path: output, samples: out.length, sampleRate };
};

module.exports.trimSilence = trimSilence;
