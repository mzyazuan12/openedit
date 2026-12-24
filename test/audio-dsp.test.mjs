import test from "node:test";
import assert from "node:assert/strict";
import { VoiceChain, Convolver, processOffline, semitonesToRatio, rng } from "../src/engine/audio/voice-dsp.js";
import { estimateFrequency, levelOf, dbToGain, gainToDb, VOLUME_MIN_DB } from "../src/engine/audio/dsp.js";
import { VOICE_PRESETS, chainSpec, voiceParams } from "../src/engine/audio/voice-presets.js";
import { timeStretch, resample } from "../src/engine/audio/stretch.js";

const RATE = 48000;
const sine = (f, n = RATE, a = 0.5) => Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / RATE));
const middle = (x) => x.subarray(8000, x.length - 8000);
const near = (value, wanted, tolerance, message) => assert.ok(Math.abs(value - wanted) <= tolerance, `${message || ""} ${value} is not within ${tolerance} of ${wanted}`);

test("decibels and semitones", () => {
  near(dbToGain(-6), 0.501, 0.001);
  near(gainToDb(2), 6.02, 0.01);
  assert.equal(dbToGain(VOLUME_MIN_DB), 0);
  assert.equal(semitonesToRatio(12), 2);
  near(semitonesToRatio(-12), 0.5, 1e-12);
});

test("pitch shift moves the frequency by the ratio and keeps length and level", () => {
  const x = sine(440);
  for (const semitones of [-12, -5, 0.01, 7, 12]) {
    const ratio = semitonesToRatio(semitones);
    const [left] = processOffline(x, x, RATE, [{ type: "pitch", ratio, formant: ratio }]);
    assert.equal(left.length, x.length);
    near(estimateFrequency(middle(left), RATE), 440 * ratio, 440 * ratio * 0.01, `${semitones} st`);
    near(levelOf(middle(left)).rms, levelOf(x).rms, 0.05);
  }
});

test("offline processing removes the latency of the pitch stage", () => {
  const impulse = new Float32Array(10000);
  impulse[3000] = 1;
  const [out] = processOffline(impulse, impulse, RATE, [{ type: "pitch", ratio: 1, formant: 1 }]);
  let at = 0;
  for (let i = 0; i < out.length; i += 1) if (Math.abs(out[i]) > Math.abs(out[at])) at = i;
  assert.equal(at, 3000);
  near(out[at], 1, 0.01);
});

test("the chain gives the same samples whatever the block size", () => {
  const spec = chainSpec({ voiceEffect: { id: "cathedral" }, pitch: 2, enhanceVoice: { intensity: 60 } });
  const x = sine(330, 24000);
  const whole = [x.slice(), x.slice()];
  const blocks = [x.slice(), x.slice()];
  new VoiceChain(RATE, spec).process(whole[0], whole[1], x.length);
  const chain = new VoiceChain(RATE, spec);
  for (let i = 0; i < x.length; i += 128) {
    const n = Math.min(128, x.length - i);
    chain.process(blocks[0].subarray(i, i + n), blocks[1].subarray(i, i + n), n);
  }
  let difference = 0;
  for (let i = 0; i < x.length; i += 1) difference = Math.max(difference, Math.abs(whole[0][i] - blocks[0][i]));
  assert.ok(difference < 1e-6, `difference ${difference}`);
});

test("partitioned convolution matches direct convolution", () => {
  const random = rng(3);
  const impulse = Float32Array.from({ length: 2500 }, (_, i) => (random() * 2 - 1) * Math.exp(-i / 400));
  const x = Float32Array.from({ length: 6000 }, () => random() * 2 - 1);
  const y = x.slice();
  new Convolver(impulse).process(y, y.length, 0, 1);
  // The convolver is one block (1024 samples) late.
  for (let n = 1024; n < 6000; n += 131) {
    let expected = 0;
    for (let k = 0; k < impulse.length && n - 1024 - k >= 0; k += 1) expected += impulse[k] * x[n - 1024 - k];
    near(y[n], expected, 1e-4);
  }
});

test("every voice preset produces finite, audible, bounded sound", () => {
  const x = Float32Array.from({ length: RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE) + 0.2 * Math.sin((2 * Math.PI * 1100 * i) / RATE));
  for (const preset of VOICE_PRESETS) {
    const [left, right] = processOffline(x, x, RATE, chainSpec({ voiceEffect: { id: preset.id } }));
    for (const channel of [left, right]) {
      assert.ok(channel.every(Number.isFinite), `${preset.id} has non-finite samples`);
      const { rms, peak } = levelOf(channel);
      assert.ok(rms > 0.03, `${preset.id} is too quiet (${rms})`);
      assert.ok(peak <= 1.2, `${preset.id} is too loud (${peak})`);
    }
  }
});

test("preset parameters, clip pitch and channel fill shape the chain", () => {
  assert.deepEqual(chainSpec({}), []);
  const params = voiceParams({ id: "chipmunk", params: {}, amount: null });
  assert.ok(Object.values(params).every(Number.isFinite));
  const spec = chainSpec({ pitch: 12, channelFill: "left" });
  assert.equal(spec[0].type, "channel");
  assert.equal(spec[1].type, "pitch");
  near(spec[1].ratio, 2, 1e-9);
  // Right channel is replaced by the left one.
  const [l, r] = processOffline(sine(300, 4000), new Float32Array(4000), RATE, chainSpec({ channelFill: "left" }));
  assert.deepEqual(r, l);
});

test("time stretch keeps the pitch; resampling changes it", () => {
  const x = sine(440);
  const fast = timeStretch([x, x], (i) => i * 2, RATE / 2, RATE);
  near(estimateFrequency(fast[0].subarray(2000, 20000), RATE), 440, 4);
  const slow = timeStretch([x, x], (i) => i * 0.5, RATE * 2, RATE);
  near(estimateFrequency(slow[0].subarray(2000, 80000), RATE), 440, 4);
  near(levelOf(slow[0].subarray(2000, 80000)).rms, levelOf(x).rms, 0.02);
  const pitched = resample([x], (i) => i * 2, RATE / 2);
  near(estimateFrequency(pitched[0], RATE), 880, 4);
});
