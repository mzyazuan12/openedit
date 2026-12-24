"use strict";
// Auto-reframe maths (src/main/ai/reframe.js) and YOLOS output decoding.
const test = require("node:test");
const assert = require("node:assert/strict");
const { coverGeometry, subjectToOffset, fillGaps, gaussianSmooth, simplifyKeys, buildReframe, pickSubject } = require("../src/main/ai/reframe");
const { decodeDetections } = require("../src/main/ai/tasks/detect");

const LANDSCAPE = { width: 1920, height: 1080 };
const PORTRAIT_CANVAS = { width: 1080, height: 1920 };

test("cover scale and limits for 16:9 media on a 9:16 canvas", () => {
  const g = coverGeometry(LANDSCAPE, PORTRAIT_CANVAS);
  // contain = 1080/1920 (width-bound), cover = 1920/1080 (height-bound)
  assert.ok(Math.abs(g.scale - (1920 / 1080) / (1080 / 1920)) < 1e-9);
  assert.ok(Math.abs(g.dh - 1920) < 1e-6);
  assert.equal(g.yMax, 0);
  // displayed width 3413.3 px on a 1080 px canvas → may move ±(3413.3-1080)/1080
  assert.ok(Math.abs(g.xMax - (g.dw - 1080) / 1080) < 1e-9);
  assert.ok(g.xMax > 2.1 && g.xMax < 2.2);
});

test("same aspect needs no zoom and cannot move", () => {
  const g = coverGeometry(LANDSCAPE, { width: 1280, height: 720 });
  assert.equal(g.scale, 1);
  assert.equal(g.xMax, 0);
  assert.equal(g.yMax, 0);
});

test("a subject is centred, and the offset is clamped to keep the canvas covered", () => {
  const g = coverGeometry(LANDSCAPE, PORTRAIT_CANVAS);
  assert.deepEqual(subjectToOffset(0.5, 0.5, g), { x: 0, y: 0 });
  // Subject at 3/4 of the width: move the clip left by a quarter of its displayed width.
  const o = subjectToOffset(0.75, 0.5, g);
  assert.ok(Math.abs(o.x - (-0.25 * g.dw * 2) / 1080) < 1e-9);
  // Subject at the very edge: clamped so the clip's right edge meets the canvas edge.
  const edge = subjectToOffset(1, 0.5, g);
  assert.equal(edge.x, -g.xMax);
  // Check coverage in pixels: left/right edges of the clip around the canvas.
  const centre = 540 + edge.x * 540;
  assert.ok(centre - g.dw / 2 <= 1e-6 && centre + g.dw / 2 >= 1080 - 1e-6);
});

test("gaps are interpolated and the ends held", () => {
  assert.deepEqual(fillGaps([null, 0.2, null, 0.4, null]), [0.2, 0.2, 0.30000000000000004, 0.4, 0.4]);
  assert.deepEqual(fillGaps([null, null]), [0.5, 0.5]);
});

test("Gaussian smoothing keeps constants and damps jitter", () => {
  assert.deepEqual(gaussianSmooth([0.3, 0.3, 0.3], 2).map((v) => +v.toFixed(9)), [0.3, 0.3, 0.3]);
  const jitter = Array.from({ length: 40 }, (_, i) => 0.5 + (i % 2 ? 0.05 : -0.05));
  const smooth = gaussianSmooth(jitter, 3);
  assert.ok(Math.max(...smooth.slice(5, 35)) - Math.min(...smooth.slice(5, 35)) < 0.01);
});

test("simplifyKeys drops collinear keys", () => {
  const keys = Array.from({ length: 11 }, (_, i) => ({ t: i * 100, x: i * 0.1, y: 0 }));
  assert.deepEqual(simplifyKeys(keys, 0.001).map((k) => k.t), [0, 1000]);
  keys[5].x = 2;
  assert.ok(simplifyKeys(keys, 0.001).some((k) => k.t === 500));
});

test("a still subject gives one static key", () => {
  const samples = Array.from({ length: 20 }, (_, i) => ({ t: i * 250_000, u: 0.7 + (i % 2) * 0.004, v: 0.4 }));
  const r = buildReframe(samples, { src: LANDSCAPE, canvas: PORTRAIT_CANVAS });
  assert.equal(r.keys.length, 1);
  assert.equal(r.keys[0].t, 0);
  assert.ok(r.keys[0].x < 0); // subject right of centre → clip moves left
  assert.ok(r.scale > 3);
});

test("a moving subject is followed smoothly, within bounds, ignoring a one-frame outlier", () => {
  const g = coverGeometry(LANDSCAPE, PORTRAIT_CANVAS);
  const samples = Array.from({ length: 41 }, (_, i) => ({ t: i * 250_000, u: 0.2 + (0.6 * i) / 40, v: 0.5 }));
  samples[20] = { t: 20 * 250_000, u: 0.95, v: 0.5 }; // false detection
  samples[25] = { t: 25 * 250_000, u: null, v: null }; // missed detection
  const r = buildReframe(samples, { src: LANDSCAPE, canvas: PORTRAIT_CANVAS });
  assert.ok(r.keys.length >= 2 && r.keys.length < 41);
  assert.equal(r.keys[0].t, 0);
  for (let i = 1; i < r.keys.length; i += 1) {
    assert.ok(r.keys[i].t > r.keys[i - 1].t);
    assert.ok(r.keys[i].x <= r.keys[i - 1].x + 1e-3, "pans one way only (outlier ignored)");
  }
  for (const k of r.keys) {
    assert.ok(Math.abs(k.x) <= g.xMax + 1e-9);
    assert.equal(k.y, 0);
  }
  assert.ok(r.keys[0].x > 0.5 && r.keys[r.keys.length - 1].x < -0.5);
});

test("pickSubject prefers people and stays with the previous one", () => {
  const person = (x0, x1, score = 0.9) => ({ label: "person", score, box: { x0, y0: 0.2, x1, y1: 0.9 } });
  const dog = { label: "coco:18", score: 0.95, box: { x0: 0, y0: 0, x1: 0.9, y1: 0.9 } };
  assert.equal(pickSubject([dog, person(0.6, 0.7)]).label, "person");
  const a = pickSubject([person(0.1, 0.3), person(0.6, 0.85)]);
  assert.ok(a.u > 0.5); // the larger person
  const b = pickSubject([person(0.1, 0.33), person(0.6, 0.8)], { u: 0.2, cy: 0.55 });
  assert.ok(b.u < 0.5); // continuity wins over a similar-size person
  assert.equal(pickSubject([]), null);
  assert.ok(Math.abs(a.v - (0.2 + 0.25 * 1.6 * 0.3)) < 1e-9); // aims at the upper body
});

test("YOLOS logits and boxes decode to normalised detections", () => {
  const classes = 92;
  const logits = new Float32Array(2 * classes).fill(-5);
  logits[1] = 6; // query 0: person
  logits[classes + 91] = 6; // query 1: no object
  const boxes = Float32Array.from([0.5, 0.5, 0.2, 0.6, 0.1, 0.1, 0.1, 0.1]);
  const dets = decodeDetections({ dims: [1, 2, classes], data: logits }, { dims: [1, 2, 4], data: boxes });
  assert.equal(dets.length, 1);
  assert.equal(dets[0].label, "person");
  assert.ok(dets[0].score > 0.9);
  assert.deepEqual(Object.values(dets[0].box).map((v) => +v.toFixed(6)), [0.4, 0.2, 0.6, 0.8]);
});
