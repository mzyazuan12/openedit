"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { PeakAccumulator, computePeaks, decodeRate } = require("../src/main/waveform");

function pcm(values) {
  const b = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => b.writeInt16LE(v, i * 2));
  return b;
}

test("peaks per window are absolute maxima scaled to 0..1", () => {
  // 8 samples/sec at 2 peaks/sec → 4 samples per peak.
  const peaks = computePeaks(pcm([100, -16384, 50, 0, 32767, 1, 2, 3]), 8, 2);
  assert.deepEqual(peaks, [0.5, 1]);
});

test("min int16 maps to 1, trailing partial window counts", () => {
  const peaks = computePeaks(pcm([-32768, 0, 0, 0, 8192]), 8, 2);
  assert.deepEqual(peaks, [1, 0.25]);
});

test("chunks split on odd byte boundaries give the same result", () => {
  const data = pcm(Array.from({ length: 1000 }, (_, i) => Math.round(Math.sin(i / 7) * 20000)));
  const whole = computePeaks(data, 1000, 10);
  const acc = new PeakAccumulator(1000, 10);
  for (let i = 0; i < data.length; i += 7) acc.push(data.subarray(i, i + 7));
  assert.deepEqual(acc.finish(), whole);
  assert.equal(whole.length, 10);
});

test("non-integer samples per peak do not drift", () => {
  const data = pcm(new Array(44100).fill(1000));
  assert.equal(computePeaks(data, 44100, 30).length, 30);
});

test("empty input and decode rate", () => {
  assert.deepEqual(computePeaks(Buffer.alloc(0), 8000, 100), []);
  assert.equal(decodeRate(100), 8000);
  assert.equal(decodeRate(1000), 20000);
  assert.equal(decodeRate(10000), 48000);
  assert.throws(() => new PeakAccumulator(0, 10));
});
