"use strict";
// Whisper through @huggingface/transformers (ONNX, CPU): the fallback caption
// engine when whisper.cpp is not installed. Reads a 16 kHz mono WAV, detects
// the language when none is given (transformers.js does not), and returns
// word-level chunks.

const fs = require("node:fs");
const { transformers, downloadProgress, loadWithRetry } = require("./hf");
const { HF_MODELS } = require("../models");

const loaded = new Map(); // model id → Promise<pipeline>

function load(config, spec, progress) {
  if (!loaded.has(spec.id)) {
    const t = transformers(config);
    const callback = downloadProgress(config, spec.id, spec.label, progress);
    const p = loadWithRetry(config, spec.id, () =>
      t.pipeline("automatic-speech-recognition", spec.id, {
        dtype: { encoder_model: "fp32", decoder_model_merged: "q8" },
        device: "cpu",
        progress_callback: callback,
      })
    ).catch((e) => {
      loaded.delete(spec.id);
      throw e;
    });
    loaded.set(spec.id, p);
  }
  return loaded.get(spec.id);
}

// 16-bit PCM WAV → Float32Array (expects the mono file written by mixArgs).
function readWav16(file) {
  const buf = fs.readFileSync(file);
  let pos = 12;
  let fmt = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === "fmt ") fmt = { channels: buf.readUInt16LE(pos + 10), sampleRate: buf.readUInt32LE(pos + 12), bits: buf.readUInt16LE(pos + 22) };
    if (id === "data") {
      if (!fmt || fmt.bits !== 16) throw new Error("Expected 16-bit PCM audio");
      const n = Math.floor(Math.min(size, buf.length - pos - 8) / 2 / fmt.channels);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i += 1) out[i] = buf.readInt16LE(pos + 8 + i * 2 * fmt.channels) / 32768;
      return { samples: out, sampleRate: fmt.sampleRate };
    }
    pos += 8 + size + (size % 2);
  }
  throw new Error("Unreadable WAV file");
}

// Language id: one decoder step after <|startoftranscript|> on the first 30 s,
// restricted to the language tokens.
async function detectLanguage(asr, samples) {
  const t = require("@huggingface/transformers");
  const { input_features } = await asr.processor(samples.subarray(0, 16000 * 30));
  const gen = asr.model.generation_config;
  const langToId = gen.lang_to_id || {};
  const entries = Object.entries(langToId);
  if (!entries.length) return null;
  const decoder_input_ids = new t.Tensor("int64", BigInt64Array.from([BigInt(gen.decoder_start_token_id)]), [1, 1]);
  const { logits } = await asr.model({ input_features, decoder_input_ids });
  const row = logits.data.subarray(logits.data.length - logits.dims.at(-1));
  let best = null;
  let bestScore = -Infinity;
  for (const [token, id] of entries) {
    if (row[id] > bestScore) {
      bestScore = row[id];
      best = token;
    }
  }
  return best ? best.replace(/[<|>]/g, "") : null;
}

function windowCuts(samples, sr, maxLen = 28, search = 6) {
  const cuts = [0];
  const hop = Math.round(sr * 0.1);
  while (samples.length - cuts[cuts.length - 1] > maxLen * sr) {
    const from = cuts[cuts.length - 1] + (maxLen - search) * sr;
    let best = from + search * sr;
    let bestE = Infinity;
    for (let a = from; a + hop <= from + search * sr; a += hop) {
      let e = 0;
      for (let i = a; i < a + hop; i += 1) e += samples[i] * samples[i];
      if (e < bestE) {
        bestE = e;
        best = a + Math.round(hop / 2);
      }
    }
    cuts.push(best);
  }
  cuts.push(samples.length);
  return cuts;
}

module.exports = async function asrOnnx({ audioPath, language, accurate = false }, { progress, config }) {
  const spec = accurate ? HF_MODELS.whisperOnnxSmall : HF_MODELS.whisperOnnx;
  const asr = await load(config, spec, progress);
  const { samples } = readWav16(audioPath);
  let lang = language || null;
  if (!lang) {
    progress({ progress: 0.05, message: "Detecting the language…" });
    lang = (await detectLanguage(asr, samples).catch(() => null)) || "en";
  }
  progress({ progress: 0.1, message: "Transcribing…" });
  // Whisper reads 30 s at a time. Cut the audio into windows of at most
  // 28 s, each ending at the quietest 100 ms of its last 6 s so words are not
  // split, and report progress per window.
  const chunks = [];
  const cuts = windowCuts(samples, 16000);
  for (let w = 0; w < cuts.length - 1; w += 1) {
    const start = cuts[w];
    const part = samples.subarray(start, cuts[w + 1]);
    if (part.length >= 1600) {
      const out = await asr(part, { return_timestamps: "word", language: lang, task: "transcribe" });
      const offset = start / 16000;
      for (const c of out.chunks || []) {
        const [s, e] = c.timestamp || [];
        chunks.push({ text: c.text, timestamp: [(Number(s) || 0) + offset, e == null ? null : Number(e) + offset] });
      }
    }
    progress({ progress: 0.1 + 0.9 * ((w + 1) / (cuts.length - 1)), message: "Transcribing…" });
  }
  return { chunks, language: lang };
};

module.exports.readWav16 = readWav16;
module.exports.windowCuts = windowCuts;
