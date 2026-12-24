import test from "node:test";
import assert from "node:assert/strict";
import { createProject, createMaterial, mainTrack, findSegment, US } from "../src/engine/project.js";
import { addMaterial, addClip, updateSegment } from "../src/engine/ops.js";
import { valueAt } from "../src/engine/keyframes.js";
import { mixdown } from "../src/engine/audiomix.js";
import { renderClip } from "../src/engine/audio/render.js";
import { fadeGain, fadeCurve, FADE_SHAPES } from "../src/engine/audio/fades.js";
import { segmentGain } from "../src/engine/audio/gain.js";
import { planDucking, duckPatch, unduckPatch, sourceRangesToTimeline, mergeRanges } from "../src/engine/audio/ducking.js";
import { detectSpeech } from "../src/engine/audio/vad.js";
import { beatsForSegment, addBeat, removeBeatNear, cutOnBeats } from "../src/engine/audio/beats.js";
import { waveformColumns } from "../src/engine/audio/waveform.js";
import { MUSIC_BEDS, synthesizeBed, bedDuration } from "../src/engine/audio/music.js";
import { encodeWav, toDataUrl } from "../src/engine/audio/wav.js";
import { dataUrlBytes } from "../src/engine/audio/analysis.js";
import { estimateFrequency, levelOf } from "../src/engine/audio/dsp.js";

const near = (value, wanted, tolerance = 1e-6) => assert.ok(Math.abs(value - wanted) <= tolerance, `${value} is not within ${tolerance} of ${wanted}`);
const clip = (fields = {}) => ({ id: "c", start: 0, duration: 4 * US, sourceStart: 0, speed: 1, volume: 1, ...fields });

test("fade curves start at silence, end at full, and follow their shape", () => {
  for (const shape of FADE_SHAPES) {
    near(fadeCurve(shape.id)(0), 0);
    near(fadeCurve(shape.id)(1), 1);
  }
  near(fadeGain(clip({ fadeIn: US }), US / 2), 0.5);
  near(fadeGain(clip({ fadeOut: US }), 3.75 * US), 0.25);
  near(fadeGain(clip({ fadeIn: US, fadeInShape: "exponential" }), US / 2), 0.125);
  near(fadeGain(clip({ fadeIn: US, fadeInShape: "equalPower" }), US / 2), Math.SQRT1_2);
});

test("clip gain: keyframed volume times fades, off switch and detached", () => {
  const keys = [{ t: 0, v: 0 }, { t: 4 * US, v: 2 }];
  near(segmentGain(clip({ keyframes: { volume: keys } }), 2 * US), 1);
  near(segmentGain(clip({ volume: 0.5, fadeIn: 2 * US }), US), 0.25);
  assert.equal(segmentGain(clip({ volume: 0.2, audioBasicOff: true }), US), 1);
  assert.equal(segmentGain(clip({ audioDetached: true }), US), 0);
});

test("renderClip applies reverse, speed, override offset and fades", () => {
  const rate = 8000;
  // One second of 200 Hz then one second of 600 Hz.
  const source = Float32Array.from({ length: 2 * rate }, (_, i) => 0.5 * Math.sin((2 * Math.PI * (i < rate ? 200 : 600) * i) / rate));
  const render = (fields, options = {}) => renderClip([source, source], clip({ duration: 2 * US, ...fields }), { sampleRate: rate, ...options })[0];

  const forward = render({});
  near(estimateFrequency(forward.subarray(100, rate - 100), rate), 200, 2);
  const backward = render({ reverse: true });
  near(estimateFrequency(backward.subarray(100, rate - 100), rate), 600, 3);
  near(estimateFrequency(backward.subarray(rate + 100, 2 * rate - 100), rate), 200, 2);

  const fast = render({ duration: US, speed: 2, keepPitch: false });
  assert.equal(fast.length, rate);
  near(estimateFrequency(fast.subarray(100, rate / 2 - 100), rate), 400, 4);
  const kept = render({ duration: US, speed: 2, keepPitch: true });
  near(estimateFrequency(kept.subarray(300, rate / 2 - 300), rate), 200, 6);

  // A processed file that starts 1 s into the source.
  const late = render({ sourceStart: US, duration: US }, { offsetUs: US });
  near(estimateFrequency(late.subarray(100, rate - 100), rate), 200, 2);

  const faded = render({ fadeIn: US });
  assert.ok(levelOf(faded.subarray(0, 400)).peak < 0.05);
  assert.ok(levelOf(faded.subarray(rate + 100, 2 * rate)).peak > 0.45);
});

test("mixdown places clips on the timeline and skips silent ones", async () => {
  const rate = 8000;
  const material = createMaterial("audio", { path: "/tone.wav", duration: US });
  let project = addMaterial(createProject(), material);
  const first = addClip(project, material.id, { at: US });
  project = first.project;
  const decode = async () => ({ channels: [new Float32Array(rate).fill(0.25), new Float32Array(rate).fill(-0.25)], sampleRate: rate });
  const urlFor = (m) => m.path;
  const { pcm, channels } = await mixdown(project, { urlFor, sampleRate: rate, decode });
  assert.equal(channels, 2);
  assert.equal(pcm.length, 2 * rate * 2);
  assert.equal(pcm[0], 0);
  near(pcm[2 * (rate + 100)], 0.25);
  near(pcm[2 * (rate + 100) + 1], -0.25);
  const ranged = await mixdown(project, { urlFor, sampleRate: rate, decode, range: { start: 1.5 * US, end: 2 * US } });
  assert.equal(ranged.pcm.length, (rate / 2) * 2);
  near(ranged.pcm[0], 0.25);
  const muted = await mixdown(updateSegment(project, first.segmentId, { disabled: true }), { urlFor, sampleRate: rate, decode, range: { start: 0, end: 2 * US } });
  assert.ok(muted.pcm.every((v) => v === 0));
});

test("speech detection finds bursts over a noise floor", () => {
  const rate = 16000;
  const samples = Float32Array.from({ length: 5 * rate }, (_, i) => {
    const t = i / rate;
    const speaking = (t > 1 && t < 2) || (t > 3.5 && t < 4);
    const noise = 0.003 * Math.sin(i * 12.9898) * Math.cos(i * 4.1);
    return noise + (speaking ? 0.3 * Math.sin(2 * Math.PI * 400 * t) : 0);
  });
  const ranges = detectSpeech(samples, rate);
  assert.equal(ranges.length, 2);
  near(ranges[0].start, US, 40_000);
  near(ranges[0].end, 2 * US, 40_000);
  near(ranges[1].start, 3.5 * US, 40_000);
  assert.deepEqual(detectSpeech(new Float32Array(rate), rate), []);
});

test("ducking dips the volume under speech with attack and release, and undoes", () => {
  const music = clip({ start: US, duration: 10 * US, volume: 0.8 });
  const speech = [{ start: 3 * US, end: 5 * US }, { start: 5.2 * US, end: 6 * US }];
  const keys = planDucking(music, speech, { amountDb: -12, attack: 250_000, release: 500_000 });
  const at = (t) => valueAt(keys, t - music.start);
  near(at(2 * US), 0.8, 1e-6);
  near(at(2.75 * US), 0.8, 1e-6);
  near(at(4 * US), 0.8 * 0.2512, 1e-3);
  // The short pause is bridged, not pumped.
  near(at(5.1 * US), 0.8 * 0.2512, 1e-3);
  near(at(6.5 * US), 0.8, 1e-6);
  assert.ok(at(2.875 * US) < 0.8 && at(2.875 * US) > 0.2);
  assert.equal(planDucking(music, [{ start: 30 * US, end: 31 * US }]), null);

  const material = createMaterial("audio", { path: "/m.wav", duration: 10 * US });
  let project = addMaterial(createProject(), material);
  const added = addClip(project, material.id, { at: 0 });
  project = added.project;
  const original = findSegment(project, added.segmentId).segment;
  project = updateSegment(project, added.segmentId, duckPatch(original, speech, { amountDb: -12 }));
  const ducked = findSegment(project, added.segmentId).segment;
  assert.ok(ducked.keyframes.volume.length >= 4);
  // Applying again does not stack on the previous dip.
  project = updateSegment(project, added.segmentId, duckPatch(ducked, speech, { amountDb: -6 }));
  near(Math.min(...findSegment(project, added.segmentId).segment.keyframes.volume.map((k) => k.v)), 0.501, 1e-3);
  project = updateSegment(project, added.segmentId, unduckPatch(findSegment(project, added.segmentId).segment));
  const restored = findSegment(project, added.segmentId).segment;
  assert.equal(restored.keyframes.volume.length, 0);
  assert.equal(restored.ducking, null);
});

test("speech ranges map from the source onto the timeline", () => {
  const segment = clip({ start: 10 * US, duration: 2 * US, sourceStart: 4 * US, speed: 2 });
  const [range] = sourceRangesToTimeline(segment, [{ start: 5 * US, end: 6 * US }]);
  near(range.start, 10.5 * US, 25_000);
  near(range.end, 11 * US, 25_000);
  assert.deepEqual(mergeRanges([{ start: 5, end: 8 }, { start: 0, end: 2 }, { start: 3, end: 6 }], 1), [{ start: 0, end: 8 }]);
});

test("beats: source to clip time, editing, and cutting the main track", () => {
  const segment = clip({ sourceStart: 2 * US, duration: 4 * US, speed: 2 });
  assert.deepEqual(beatsForSegment(segment, [US, 2 * US, 4 * US, 12 * US]), [0, US]);
  assert.deepEqual(beatsForSegment({ ...segment, reverse: true }, [4 * US]), [3 * US]);
  assert.deepEqual(addBeat({ ...segment, beats: [US] }, 2 * US), [US, 2 * US]);
  assert.deepEqual(addBeat({ ...segment, beats: [US] }, US + 1000), [US]);
  assert.deepEqual(removeBeatNear({ ...segment, beats: [US, 2 * US] }, US + 5000), [2 * US]);

  const video = createMaterial("video", { path: "/v.mp4", duration: 10 * US, width: 100, height: 100 });
  const music = createMaterial("audio", { path: "/m.wav", duration: 10 * US });
  let project = addMaterial(addMaterial(createProject(), video), music);
  project = addClip(project, video.id).project;
  const added = addClip(project, music.id, { at: 0, fields: { beats: [2 * US, 4 * US, 4.1 * US, 7 * US] } });
  const result = cutOnBeats(added.project, added.segmentId);
  assert.equal(result.cuts, 3);
  assert.deepEqual(mainTrack(result.project).segments.map((s) => s.start), [0, 2 * US, 4 * US, 7 * US]);
});

test("waveform columns follow trim, speed and volume", () => {
  const waveform = { peaksPerSecond: 10, peaks: Array.from({ length: 100 }, (_, i) => (i < 50 ? 0.2 : 0.8)) };
  const half = waveformColumns(clip({ sourceStart: 4 * US, duration: 2 * US }), waveform, 4);
  assert.deepEqual([...half].map((v) => Math.round(v * 10) / 10), [0.2, 0.2, 0.8, 0.8]);
  const quiet = waveformColumns(clip({ sourceStart: 6 * US, duration: 2 * US, volume: 0.5 }), waveform, 2);
  near(quiet[0], 0.4, 1e-6);
  assert.equal(waveformColumns(clip(), null, 3).length, 3);
});

test("music beds are deterministic, loopable and at a sane level", () => {
  const bed = MUSIC_BEDS.find((b) => b.id === "trap");
  const a = synthesizeBed(bed.id, 22050);
  const b = synthesizeBed(bed.id, 22050);
  assert.deepEqual(a.channels[0], b.channels[0]);
  assert.equal(a.channels[0].length, Math.round(bedDuration(bed) * 22050));
  const { peak, rms } = levelOf(a.channels[0]);
  assert.ok(peak <= 0.71 && rms > 0.05);
  const x = a.channels[0];
  assert.ok(Math.abs(x[0] - x[x.length - 1]) < 0.1, "click at the loop point");
});

test("WAV bytes carry the header and clamp samples", () => {
  const bytes = encodeWav([Float32Array.from([0, 2]), Float32Array.from([-2, 0.5])], 44100);
  const view = new DataView(bytes.buffer);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), "RIFF");
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint32(40, true), 8);
  assert.equal(view.getInt16(46, true), -32768);
  assert.equal(view.getInt16(48, true), 32767);
});

test("generated sounds are read from their data URL without fetching", () => {
  const bytes = encodeWav([Float32Array.from([0.5, -0.5])], 8000);
  assert.deepEqual(dataUrlBytes(toDataUrl(bytes)), bytes);
});
