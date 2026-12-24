"use strict";
// Background removal (worker side) with MODNet (Apache-2.0).
//
// Two ffmpeg decoders run in lockstep over the requested source range: one
// gives full-size RGBA frames, the other small RGB frames at the model size
// (short side 352, like the reference's 360 × 640 working size). Each matte
// is smoothed over time (motion-adaptive running average: still areas are
// averaged to stop flicker, moving edges follow immediately), upsampled into
// the alpha channel, and the frames are encoded to WebM VP9 with alpha (video)
// or PNG (image). The source's sound for the same range is kept.

const path = require("node:path");
const fs = require("node:fs");
const { FrameReader, FrameWriter, rgbToTensor, resampleTable, writeAlpha, modelSize } = require("./frames");
const { decodeFramesArgs, encodeAlphaWebmArgs, encodePngArgs } = require("../ffargs");
const { US } = require("../util");

const sessions = new Map();

async function session(modelPath) {
  if (!sessions.has(modelPath)) {
    const ort = require("onnxruntime-node");
    const p = ort.InferenceSession.create(modelPath, { executionProviders: ["cpu"], graphOptimizationLevel: "all" });
    p.catch(() => sessions.delete(modelPath));
    sessions.set(modelPath, p);
  }
  return sessions.get(modelPath);
}

async function runMatte(sess, rgb, mw, mh) {
  const ort = require("onnxruntime-node");
  const input = new ort.Tensor("float32", rgbToTensor(rgb, mw, mh, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]), [1, 3, mh, mw]);
  const out = await sess.run({ [sess.inputNames[0]]: input });
  return out[sess.outputNames[0]].data;
}

// Motion-adaptive temporal smoothing, in place on `state` (previous matte).
function smoothMatte(state, matte) {
  if (!state) return Float32Array.from(matte);
  for (let i = 0; i < matte.length; i += 1) {
    const d = matte[i] - state[i];
    const w = Math.min(1, 0.4 + 3 * Math.abs(d));
    state[i] += w * d;
  }
  return state;
}

// Crushes near-0 / near-1 values so the background is fully clear and the
// subject fully solid.
function levels(matte, out = new Float32Array(matte.length)) {
  for (let i = 0; i < matte.length; i += 1) {
    const v = (matte[i] - 0.04) / 0.92;
    out[i] = v <= 0 ? 0 : v >= 1 ? 1 : v;
  }
  return out;
}

module.exports = async function matte(job, { progress }) {
  const { path: input, kind, start = 0, duration = 0, width, height, fps, audio, output, modelPath } = job;
  const sess = await session(modelPath);
  const image = kind === "image";
  const { width: mw, height: mh } = modelSize(width, height);
  const expected = image ? 1 : Math.max(1, Math.round((duration / US) * fps));
  const full = new FrameReader(decodeFramesArgs({ path: input, start, duration, fps, width, height, image, pixFmt: "rgba", frames: expected }), width * height * 4);
  const small = new FrameReader(decodeFramesArgs({ path: input, start, duration, fps, width: mw, height: mh, image, pixFmt: "rgb24", frames: expected }), mw * mh * 3);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const tmp = `${output}.part${image ? ".png" : ".webm"}`;
  const writer = new FrameWriter(image ? encodePngArgs({ width, height, output: tmp }) : encodeAlphaWebmArgs({ width, height, fps, output: tmp, audio, durationUs: duration }));
  const tables = { xs: resampleTable(mw, width), ys: resampleTable(mh, height) };
  let state = null;
  const shaped = new Float32Array(mw * mh);
  let frames = 0;
  const t0 = Date.now();
  // One-frame pipeline: the model works on frame n+1 (on ONNX Runtime's
  // threads) while frame n is smoothed, upsampled and handed to the encoder.
  const read = () => Promise.all([full.next(), small.next()]);
  const finish = async ({ rgba, infer }) => {
    const raw = await infer;
    state = image ? Float32Array.from(raw) : smoothMatte(state, raw);
    writeAlpha(levels(state, shaped), mw, mh, rgba, width, height, tables);
    await writer.write(rgba);
    frames += 1;
    const secs = (Date.now() - t0) / 1000;
    progress({ progress: Math.min(0.99, frames / expected), message: image ? "Removing background…" : `Removing background: frame ${frames} of ${expected} (${(frames / Math.max(secs, 1e-3)).toFixed(1)} fps)`, frame: frames, frames: expected });
  };
  try {
    let pending = null;
    for (let next = read(); ; ) {
      const [rgba, rgb] = await next;
      if (!rgba || !rgb) break;
      const job = { rgba, infer: runMatte(sess, rgb, mw, mh) };
      job.infer.catch(() => {});
      next = read();
      if (pending) await finish(pending);
      pending = job;
    }
    if (pending) await finish(pending);
    if (!frames) throw new Error("No frames could be read from the clip");
    await writer.end();
  } catch (e) {
    full.kill();
    small.kill();
    writer.kill();
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  full.kill();
  small.kill();
  fs.renameSync(tmp, output);
  const seconds = (Date.now() - t0) / 1000;
  return { path: output, frames, width, height, duration: image ? null : Math.round((frames / fps) * US), fps: frames / Math.max(seconds, 1e-3) };
};

module.exports.smoothMatte = smoothMatte;
module.exports.levels = levels;
