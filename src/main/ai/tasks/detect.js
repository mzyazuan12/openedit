"use strict";
// Subject tracking for auto reframe (worker side): samples a frame every
// `interval` µs, runs YOLOS-tiny (Apache-2.0, COCO) and picks the main subject
// in each frame (people first, continuity with the previous pick).

const { FrameReader, rgbToTensor, modelSize } = require("./frames");
const { decodeFramesArgs } = require("../ffargs");
const { pickSubject } = require("../reframe");
const { US } = require("../util");

const PERSON = 1; // COCO label id in the YOLOS head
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

// YOLOS outputs → [{ label, score, box (normalised x0,y0,x1,y1) }].
function decodeDetections(logits, boxes, threshold = 0.3) {
  const [, queries, classes] = logits.dims;
  const L = logits.data;
  const B = boxes.data;
  const out = [];
  for (let q = 0; q < queries; q += 1) {
    const o = q * classes;
    let max = -Infinity;
    for (let c = 0; c < classes; c += 1) max = Math.max(max, L[o + c]);
    let sum = 0;
    for (let c = 0; c < classes; c += 1) sum += Math.exp(L[o + c] - max);
    let best = -1;
    let bestP = 0;
    for (let c = 0; c < classes - 1; c += 1) {
      const p = Math.exp(L[o + c] - max) / sum;
      if (p > bestP) {
        bestP = p;
        best = c;
      }
    }
    if (bestP < threshold) continue;
    const [cx, cy, w, h] = [B[q * 4], B[q * 4 + 1], B[q * 4 + 2], B[q * 4 + 3]];
    out.push({ label: best === PERSON ? "person" : `coco:${best}`, score: bestP, box: { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 } });
  }
  return out;
}

module.exports = async function detect({ path: input, start = 0, duration = 0, width, height, interval = 250_000, image = false, modelPath }, { progress }) {
  const ort = require("onnxruntime-node");
  const sess = await session(modelPath);
  const { width: mw, height: mh } = modelSize(width, height, 384, 16);
  const fps = US / interval;
  const expected = image ? 1 : Math.max(1, Math.round(duration / interval));
  const reader = new FrameReader(decodeFramesArgs({ path: input, start, duration, fps, width: mw, height: mh, pixFmt: "rgb24", frames: expected, image }), mw * mh * 3);
  const samples = [];
  let prev = null;
  try {
    for (let i = 0; ; i += 1) {
      const rgb = await reader.next();
      if (!rgb) break;
      const tensor = new ort.Tensor("float32", rgbToTensor(rgb, mw, mh, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]), [1, 3, mh, mw]);
      const out = await sess.run({ pixel_values: tensor });
      const subject = pickSubject(decodeDetections(out.logits, out.pred_boxes), prev);
      if (subject) prev = subject;
      samples.push({ t: Math.round(i * interval), u: subject ? subject.u : null, v: subject ? subject.v : null, label: subject ? subject.label : null });
      progress({ progress: Math.min(0.99, (i + 1) / expected), message: `Tracking the subject (${i + 1} of ${expected})` });
    }
  } finally {
    reader.kill();
  }
  return { samples };
};

module.exports.decodeDetections = decodeDetections;
