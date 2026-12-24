"use strict";
// Vocal / instrumental separation (worker side) with HT-Demucs (MIT).
// The source range is decoded to 44.1 kHz stereo, normalised like Demucs does
// (mean/std of the mono mix), separated in 7.8 s segments with 25 % overlap
// and linear cross-fades, and written as a 44.1 kHz stereo WAV.

const fs = require("node:fs");
const path = require("node:path");
const { decodeAudioArgs } = require("../ffargs");
const { spawnProcess, encodeWav, f32 } = require("../util");
const { ffmpegPath } = require("../../bins");

const SR = 44100;
const SEGMENT = 343980; // 7.8 s, fixed by the exported graph
const SOURCES = ["drums", "bass", "other", "vocals"];

let cached = null; // { modelPath, promise }

function session(modelPath) {
  if (!cached || cached.modelPath !== modelPath) {
    const ort = require("onnxruntime-node");
    const promise = ort.InferenceSession.create(modelPath, {
      executionProviders: ["cpu"],
      graphOptimizationLevel: "all",
      // Both of these ask for one block of more than 2 GB, which Electron's
      // allocator refuses by ending the process.
      enableCpuMemArena: false,
      enableMemPattern: false,
    });
    promise.catch(() => (cached = null));
    cached = { modelPath, promise };
  }
  return cached.promise;
}

function fadeWindow(n, overlap) {
  const w = new Float32Array(n).fill(1);
  for (let i = 0; i < overlap; i += 1) {
    const v = (i + 1) / (overlap + 1);
    w[i] = v;
    w[n - 1 - i] = v;
  }
  return w;
}

module.exports = async function separate({ path: input, start = 0, duration = 0, stem = "vocals", output, modelPath }, { progress }) {
  const ort = require("onnxruntime-node");
  progress({ progress: 0, message: "Loading the separation model…" });
  const sess = await session(modelPath);
  const { stdout } = await spawnProcess(ffmpegPath, decodeAudioArgs({ path: input, start, duration, sampleRate: SR, channels: 2 }));
  const inter = f32(stdout);
  const total = Math.floor(inter.length / 2);
  if (total < SR * 0.1) throw new Error("The clip has no sound to separate");
  // Planar copy + Demucs-style normalisation.
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  let mean = 0;
  for (let i = 0; i < total; i += 1) {
    left[i] = inter[2 * i];
    right[i] = inter[2 * i + 1];
    mean += (left[i] + right[i]) / 2;
  }
  mean /= total;
  let varSum = 0;
  for (let i = 0; i < total; i += 1) varSum += ((left[i] + right[i]) / 2 - mean) ** 2;
  const std = Math.sqrt(varSum / total) || 1;
  for (let i = 0; i < total; i += 1) {
    left[i] = (left[i] - mean) / std;
    right[i] = (right[i] - mean) / std;
  }
  const overlap = Math.floor(SEGMENT / 4);
  const stride = SEGMENT - overlap;
  const chunks = Math.max(1, Math.ceil((total - overlap) / stride));
  const window = fadeWindow(SEGMENT, overlap);
  const outL = new Float32Array(total);
  const outR = new Float32Array(total);
  const weight = new Float32Array(total);
  const want = stem === "vocals" ? [3] : [0, 1, 2];
  const x = new Float32Array(2 * SEGMENT);
  for (let c = 0; c < chunks; c += 1) {
    const s = c * stride;
    const len = Math.min(SEGMENT, total - s);
    x.fill(0);
    x.set(left.subarray(s, s + len), 0);
    x.set(right.subarray(s, s + len), SEGMENT);
    const out = await sess.run({ mix: new ort.Tensor("float32", x, [1, 2, SEGMENT]) });
    const stems = out[sess.outputNames[0]].data; // [1, 4, 2, SEGMENT]
    for (let i = 0; i < len; i += 1) {
      let l = 0;
      let r = 0;
      for (const k of want) {
        l += stems[(k * 2) * SEGMENT + i];
        r += stems[(k * 2 + 1) * SEGMENT + i];
      }
      const w = window[i];
      outL[s + i] += l * w;
      outR[s + i] += r * w;
      weight[s + i] += w;
    }
    progress({ progress: (c + 1) / chunks, message: `Separating ${stem === "vocals" ? "vocals" : "the instrumental"} (${c + 1} of ${chunks})` });
  }
  const outInter = new Float32Array(total * 2);
  for (let i = 0; i < total; i += 1) {
    const w = weight[i] || 1;
    outInter[2 * i] = (outL[i] / w) * std + mean;
    outInter[2 * i + 1] = (outR[i] / w) * std + mean;
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const tmp = `${output}.tmp`;
  fs.writeFileSync(tmp, encodeWav(outInter, SR, 2));
  fs.renameSync(tmp, output);
  return { path: output, samples: total, sampleRate: SR, model: "htdemucs", sources: SOURCES };
};
