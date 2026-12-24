"use strict";
// Beat tracker (src/main/ai/beats.js) on synthetic signals with known beats.
const test = require("node:test");
const assert = require("node:assert/strict");
const { detectBeats, fft, onsetEnvelope, linearBpm, SR } = require("../src/main/ai/beats");

// Deterministic noise so runs are repeatable.
function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
}

// Click track: a short 1 kHz click (4 ms decay) on every beat, plus faint noise.
function clickTrack(bpm, seconds, { offset = 0.37, sound = "click" } = {}) {
  const x = new Float32Array(Math.round(seconds * SR));
  const rand = rng(7);
  const truth = [];
  for (let t = offset; t < seconds - 0.1; t += 60 / bpm) {
    truth.push(t);
    const s0 = Math.round(t * SR);
    for (let i = 0; i < SR && s0 + i < x.length; i += 1) {
      const tt = i / SR;
      let v;
      if (sound === "kick") v = Math.sin(2 * Math.PI * (55 + 100 * Math.exp(-tt / 0.03)) * tt) * Math.exp(-tt / 0.12);
      else if (sound === "snare") v = rand() * Math.exp(-tt / 0.05);
      else v = Math.sin(2 * Math.PI * 1000 * tt) * Math.exp(-tt / 0.004);
      x[s0 + i] += 0.7 * v;
    }
  }
  for (let i = 0; i < x.length; i += 1) x[i] += 0.002 * rand();
  return { samples: x, truth };
}

function nearestErrors(beats, truth) {
  return beats.map((b) => Math.min(...truth.map((t) => Math.abs(t - b))));
}

test("fft matches a direct DFT", () => {
  const n = 16;
  const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i) + 0.5 * Math.cos(3 * i));
  const im = new Float64Array(n);
  const copy = Float64Array.from(re);
  fft(re, im);
  for (let k = 0; k < n; k += 1) {
    let r = 0;
    let m = 0;
    for (let t = 0; t < n; t += 1) {
      r += copy[t] * Math.cos((-2 * Math.PI * k * t) / n);
      m += copy[t] * Math.sin((-2 * Math.PI * k * t) / n);
    }
    assert.ok(Math.abs(r - re[k]) < 1e-9 && Math.abs(m - im[k]) < 1e-9);
  }
});

test("120 BPM click track: tempo within ±1 BPM, every beat within 20 ms", () => {
  const { samples, truth } = clickTrack(120, 30);
  const { beats, bpm } = detectBeats(samples, SR);
  assert.ok(Math.abs(bpm - 120) <= 1, `bpm ${bpm}`);
  assert.ok(beats.length >= truth.length - 1, `${beats.length} of ${truth.length} beats`);
  const errors = nearestErrors(beats, truth);
  assert.ok(Math.max(...errors) <= 0.02, `max error ${Math.max(...errors)}`);
  // and no beat is missed
  const missed = truth.filter((t) => Math.min(...beats.map((b) => Math.abs(b - t))) > 0.02);
  assert.ok(missed.length <= 1, `missed ${missed.length}`);
});

for (const [bpm, sound] of [[90, "click"], [128, "kick"], [100, "snare"]]) {
  test(`${bpm} BPM ${sound} track`, () => {
    const { samples, truth } = clickTrack(bpm, 24, { sound, offset: 0.52 });
    const r = detectBeats(samples, SR);
    assert.ok(Math.abs(r.bpm - bpm) <= 1, `bpm ${r.bpm}`);
    assert.ok(Math.max(...nearestErrors(r.beats, truth)) <= 0.02);
  });
}

test("level 2 keeps every other beat", () => {
  const { samples } = clickTrack(120, 20);
  const all = detectBeats(samples, SR);
  const half = detectBeats(samples, SR, { level: 2 });
  assert.ok(Math.abs(half.beats.length - all.beats.length / 2) <= 1);
  for (let i = 1; i < half.beats.length; i += 1) assert.ok(Math.abs(half.beats[i] - half.beats[i - 1] - 1) < 0.03);
});

test("silence and a steady tone have no beats", () => {
  assert.deepEqual(detectBeats(new Float32Array(SR * 5), SR), { beats: [], bpm: 0 });
  const tone = Float32Array.from({ length: SR * 5 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR));
  assert.equal(detectBeats(tone, SR).beats.length, 0);
});

test("onset envelope peaks at the clicks and linearBpm fits the slope", () => {
  const { samples } = clickTrack(120, 4, { offset: 1 });
  const { envelope, frameRate } = onsetEnvelope(samples, SR);
  let best = 0;
  for (let i = 1; i < envelope.length; i += 1) if (envelope[i] > envelope[best]) best = i;
  const t = best / frameRate;
  assert.ok([1, 1.5, 2, 2.5, 3, 3.5].some((b) => Math.abs(b - t) < 0.03), `peak at ${t}`);
  assert.equal(Math.round(linearBpm([0, 0.5, 1, 1.5, 2])), 120);
});
