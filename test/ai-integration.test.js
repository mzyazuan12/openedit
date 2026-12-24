"use strict";
// End-to-end tests of window.openedit.ai's main-process side with the real
// models (downloaded on first run into the shared model cache:
// $OPENEDIT_MODELS_DIR or ~/Library/Application Support/Openedit/models).
// Inputs are generated here (TTS, ffmpeg test sources); nothing private.
//
// OPENEDIT_AI_BENCH=1 also runs the 1080p background-removal benchmark.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createAi } = require("../src/main/ai");
const { ffmpegPath, ffprobePath, run } = require("../src/main/bins");
const { spawnProcess, encodeWav } = require("../src/main/ai/util");
const ff = require("../src/main/ai/ffargs");
const { findWhisperCli } = require("../src/main/ai/whisper-cpp");
const { SR: BEAT_SR } = require("../src/main/ai/beats");

const LONG = { timeout: 20 * 60 * 1000 };
const MODELS_DIR = process.env.OPENEDIT_MODELS_DIR || (process.platform === "darwin" ? path.join(os.homedir(), "Library", "Application Support", "Openedit", "models") : path.join(os.homedir(), ".cache", "openedit", "models"));
fs.mkdirSync(MODELS_DIR, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "oe-ai-it-"));
fs.symlinkSync(MODELS_DIR, path.join(userData, "models"));
const fixtures = path.join(userData, "fixtures");
fs.mkdirSync(fixtures);

const events = [];
const ai = createAi({ userData, emit: (channel, payload) => events.push({ channel, ...payload }) });

test.after(async () => {
  await ai.dispose();
  fs.rmSync(userData, { recursive: true, force: true });
});

const SENTENCE = "Openedit writes captions on your own computer. Every word stays private, and nothing is uploaded.";
const EXPECTED = ["openedit", "writes", "captions", "on", "your", "own", "computer", "every", "word", "stays", "private", "and", "nothing", "is", "uploaded"];

async function ffmpeg(args) {
  await run(ffmpegPath, ["-hide_banner", "-nostdin", "-v", "error", "-y", ...args]);
}

async function probeJson(file, extra = []) {
  const { stdout } = await run(ffprobePath, ["-v", "error", ...extra, "-print_format", "json", "-show_format", "-show_streams", file]);
  return JSON.parse(stdout.toString());
}

// Unweighted RMS level (dBFS) after optional filters.
async function rmsDb(file, filters = null) {
  const af = [filters, "astats=metadata=0:measure_perchannel=none"].filter(Boolean).join(",");
  const { stderr } = await spawnProcess(ffmpegPath, ["-hide_banner", "-nostdin", "-v", "info", "-i", file, "-map", "0:a:0", "-af", af, "-f", "null", "-"]);
  const m = /RMS level dB:\s*(-?[\d.]+|-inf)/.exec(stderr.slice(stderr.lastIndexOf("Overall")));
  return m ? Number(m[1]) : null;
}

async function loudness(file, trim = null) {
  const af = [trim, "ebur128=peak=true"].filter(Boolean).join(",");
  const { stderr } = await spawnProcess(ffmpegPath, ["-hide_banner", "-nostdin", "-v", "info", "-i", file, "-map", "0:a:0", "-af", af, "-f", "null", "-"]);
  return ff.parseEbur128(stderr);
}

function wordsOf(text) {
  return String(text).toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/).filter(Boolean);
}

function recall(expected, got) {
  const set = new Set(got.map((w) => w.replace(/'s$/, "")));
  return expected.filter((w) => set.has(w) || (w === "openedit" && (set.has("open") || [...set].some((g) => g.startsWith("open"))))).length / expected.length;
}

function checkCues(result, { from, to }) {
  assert.ok(result.cues.length >= 1);
  let prevEnd = -1;
  for (const cue of result.cues) {
    assert.ok(Number.isInteger(cue.start) && Number.isInteger(cue.end) && cue.end > cue.start);
    assert.ok(cue.start >= prevEnd, "cues are ordered and do not overlap");
    prevEnd = cue.end;
    let prevWord = -1;
    for (const w of cue.words) {
      assert.ok(Number.isInteger(w.start) && Number.isInteger(w.end) && w.end >= w.start);
      assert.ok(w.start >= prevWord, "word times are ordered");
      assert.ok(w.start >= cue.start && w.end <= cue.end);
      prevWord = w.start;
    }
  }
  assert.ok(result.cues[0].start >= from - 300_000, `first word at ${result.cues[0].start}`);
  assert.ok(result.cues.at(-1).end <= to + 800_000, `last cue ends at ${result.cues.at(-1).end}`);
}

let speech = null; // { path, duration }

test("voices: Kokoro voices first, macOS voices grouped", async () => {
  const list = await ai.voices();
  assert.equal(list[0].id, "kokoro:af_heart");
  assert.ok(list.filter((v) => v.id.startsWith("kokoro:")).length === 28);
  for (const v of list) assert.ok(v.id && v.name && v.language && v.group);
  if (process.platform === "darwin") assert.ok(list.some((v) => v.group === "System voices"));
});

test("tts: Kokoro writes a WAV; second request is cached", LONG, async (t) => {
  const started = Date.now();
  speech = await ai.tts({ text: SENTENCE, voice: "kokoro:af_heart", speed: 1 });
  const seconds = (Date.now() - started) / 1000;
  assert.ok(fs.existsSync(speech.path) && speech.path.startsWith(path.join(userData, "generated")));
  assert.ok(Number.isInteger(speech.duration) && speech.duration > 3_000_000 && speech.duration < 15_000_000, `${speech.duration}`);
  const info = await probeJson(speech.path);
  assert.equal(info.streams[0].sample_rate, "24000");
  assert.ok(events.some((e) => e.task === "tts"));
  const again = Date.now();
  const cached = await ai.tts({ text: SENTENCE, voice: "kokoro:af_heart", speed: 1 });
  assert.equal(cached.path, speech.path);
  assert.ok(Date.now() - again < 1000);
  // Real-time factor without model loading: a fresh sentence on the warm model.
  const warm = Date.now();
  const second = await ai.tts({ text: "A second sentence, spoken by the same warm model, to measure its speed.", voice: "kokoro:bm_george", speed: 1.2 });
  const rtf = (Date.now() - warm) / 1000 / (second.duration / 1e6);
  t.diagnostic(`Kokoro: first call ${seconds.toFixed(1)} s (incl. model load) for ${(speech.duration / 1e6).toFixed(2)} s; warm RTF ${rtf.toFixed(3)}`);
  assert.ok(second.duration > 2_000_000); // speed is reported, not asserted: it depends on machine load
});

test("tts: macOS system voice with speed", { skip: process.platform !== "darwin", timeout: 120_000 }, async () => {
  const voices = await ai.voices();
  const v = voices.find((x) => x.id === "system:Samantha") || voices.find((x) => x.group === "System voices" && x.language === "en-US");
  const normal = await ai.tts({ text: "Testing the system voice at two speeds.", voice: v.id, speed: 1 });
  const fast = await ai.tts({ text: "Testing the system voice at two speeds.", voice: v.id, speed: 1.5 });
  assert.ok(normal.duration > 1_000_000);
  const ratio = fast.duration / normal.duration;
  assert.ok(ratio > 0.55 && ratio < 0.78, `ratio ${ratio}`);
});

test("captions (whisper.cpp): words come back with ordered timeline times", { ...LONG, skip: !findWhisperCli() && "whisper-cli not installed" }, async (t) => {
  assert.ok(speech, "needs the TTS test");
  const start = 1_500_000;
  const started = Date.now();
  const result = await ai.captions({ segments: [{ path: speech.path, start, duration: speech.duration, sourceStart: 0, speed: 1 }], language: null });
  const seconds = (Date.now() - started) / 1000;
  assert.equal(result.language, "en");
  const words = result.cues.flatMap((c) => c.words.map((w) => w.text));
  const r = recall(EXPECTED, wordsOf(words.join(" ")));
  assert.ok(r >= 0.8, `recall ${r}: ${result.cues.map((c) => c.text).join(" | ")}`);
  checkCues(result, { from: start, to: start + speech.duration });
  for (const c of result.cues) assert.ok(c.text.length <= 55);
  t.diagnostic(`whisper.cpp base: ${seconds.toFixed(2)} s for ${((speech.duration + start) / 1e6).toFixed(1)} s of audio → ${(seconds / ((speech.duration + start) / 60e6)).toFixed(1)} s per minute; cues: ${result.cues.map((c) => c.text).join(" | ")}`);
});

test("captions (ONNX Whisper fallback): same contract, language detected", LONG, async (t) => {
  assert.ok(speech, "needs the TTS test");
  // Two clips: the speech at 2x speed from 0.5 s, then a silent gap.
  const segments = [{ path: speech.path, start: 500_000, duration: Math.round(speech.duration / 1.25), sourceStart: 0, speed: 1.25 }];
  const started = Date.now();
  const result = await ai.captions({ segments, language: null, engine: "onnx" });
  const seconds = (Date.now() - started) / 1000;
  assert.equal(result.language, "en");
  const r = recall(EXPECTED, wordsOf(result.cues.map((c) => c.text).join(" ")));
  assert.ok(r >= 0.75, `recall ${r}: ${result.cues.map((c) => c.text).join(" | ")}`);
  checkCues(result, { from: 500_000, to: 500_000 + segments[0].duration });
  t.diagnostic(`ONNX whisper-base: ${seconds.toFixed(2)} s for ${(segments[0].duration / 1e6).toFixed(1)} s (incl. load); cues: ${result.cues.map((c) => c.text).join(" | ")}`);
});

test("audio: normalize hits the target loudness, denoise lowers the noise floor", LONG, async () => {
  assert.ok(speech, "needs the TTS test");
  const noisy = path.join(fixtures, "speech-noise.wav");
  // 1 s of noise, then the speech, over pink noise; mono 48 kHz.
  await ffmpeg(["-i", speech.path, "-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.05:d=9:r=48000:s=3", "-filter_complex", "[0]aresample=48000,adelay=1000:all=1,apad,atrim=0:9[v];[v][1]amix=inputs=2:normalize=0,volume=0.6", "-ac", "1", "-c:a", "pcm_s16le", noisy]);
  const before = { noise: (await loudness(noisy, "atrim=0:0.9")).integrated, all: (await loudness(noisy)).integrated };

  const norm = await ai.processAudio({ task: "normalize", path: noisy, start: 0, duration: 9_000_000 });
  assert.ok(Math.abs((await loudness(norm.path)).integrated - -23) <= 1, "default target -23 LUFS");
  assert.ok(Math.abs(norm.duration - 9_000_000) < 50_000);
  const yt = await ai.processAudio({ task: "normalize", path: noisy, start: 0, duration: 9_000_000, target: "youtube" });
  const ytLoud = await loudness(yt.path);
  assert.ok(Math.abs(ytLoud.integrated - -14) <= 1, `youtube ${ytLoud.integrated}`);
  assert.ok(ytLoud.truePeak <= -0.5, `true peak ${ytLoud.truePeak}`);

  const den = await ai.processAudio({ task: "denoise", path: noisy, start: 0, duration: 9_000_000 });
  const after = { noise: (await loudness(den.path, "atrim=0:0.9")).integrated, speech: (await loudness(den.path, "atrim=1.5:5")).integrated };
  const speechBefore = (await loudness(noisy, "atrim=1.5:5")).integrated;
  assert.ok(before.noise - after.noise >= 6, `noise ${before.noise} → ${after.noise}`);
  assert.ok(Math.abs(speechBefore - after.speech) <= 2, `speech ${speechBefore} → ${after.speech}`);

  const enh = await ai.processAudio({ task: "enhance", path: noisy, start: 2_000_000, duration: 4_000_000 });
  assert.ok(Math.abs(enh.duration - 4_000_000) < 50_000);
  assert.ok(Math.abs((await loudness(enh.path)).integrated - -16) <= 1.5);

  const quiet = path.join(fixtures, "silence.wav");
  await ffmpeg(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "2", quiet]);
  await assert.rejects(ai.processAudio({ task: "normalize", path: quiet }), /too quiet/);
});

test("audio: HT-Demucs separates a voice from a backing track", LONG, async (t) => {
  assert.ok(speech, "needs the TTS test");
  const song = path.join(fixtures, "song.wav");
  await ffmpeg([
    "-i", speech.path, "-f", "lavfi", "-i", "sine=f=110:d=9:sample_rate=44100", "-f", "lavfi", "-i", "sine=f=220:d=9:sample_rate=44100",
    "-filter_complex", "[0]aresample=44100,adelay=500:all=1,apad,atrim=0:9,pan=stereo|c0=c0|c1=c0,volume=0.7[v];[1]volume=0.4,pan=stereo|c0=c0|c1=0.4*c0[b];[2]volume=0.25,tremolo=f=4:d=0.9,pan=stereo|c0=0.4*c0|c1=c0[c];[v][b][c]amix=inputs=3:normalize=0",
    "-c:a", "pcm_s16le", song,
  ]);
  const started = Date.now();
  const vocals = await ai.processAudio({ task: "vocals", path: song, start: 0, duration: 9_000_000 });
  const seconds = (Date.now() - started) / 1000;
  assert.equal(vocals.quality, "high");
  assert.ok(Math.abs(vocals.duration - 9_000_000) < 50_000);
  const inst = await ai.processAudio({ task: "instrumental", path: song, start: 0, duration: 9_000_000 });
  assert.equal(inst.quality, "high");
  // The speech band (300 Hz–3 kHz) is mostly voice: it should drop in the
  // instrumental; the 110 Hz bass line should drop in the vocals.
  const speechBand = "highpass=f=300,lowpass=f=3000";
  const bass = "bandpass=f=110:width_type=q:width=8,bandpass=f=110:width_type=q:width=8";
  const mixBand = await rmsDb(song, speechBand);
  const instBand = await rmsDb(inst.path, speechBand);
  const mixBass = await rmsDb(song, bass);
  const vocBass = await rmsDb(vocals.path, bass);
  const instBass = await rmsDb(inst.path, bass);
  assert.ok(mixBand - instBand >= 10, `speech band ${mixBand} → ${instBand}`);
  assert.ok(mixBass - vocBass >= 10, `bass ${mixBass} → ${vocBass}`);
  assert.ok(Math.abs(mixBass - instBass) <= 3, `bass kept in the instrumental ${mixBass} → ${instBass}`);
  const mixLow = mixBass;
  const vocLow = vocBass;
  t.diagnostic(`HT-Demucs: ${seconds.toFixed(1)} s for 9 s of audio (incl. model load); speech band −${(mixBand - instBand).toFixed(1)} dB in instrumental, bass −${(mixLow - vocLow).toFixed(1)} dB in vocals`);
});

test("beats: click-track file at 120 BPM", LONG, async () => {
  const sr = BEAT_SR;
  const x = new Float32Array(sr * 20);
  const truth = [];
  for (let t = 0.25; t < 19.8; t += 0.5) {
    truth.push(t);
    const s0 = Math.round(t * sr);
    for (let i = 0; i < 0.05 * sr; i += 1) x[s0 + i] += 0.8 * Math.sin((2 * Math.PI * 1500 * i) / sr) * Math.exp(-i / (0.004 * sr));
  }
  const file = path.join(fixtures, "clicks.wav");
  fs.writeFileSync(file, encodeWav(x, sr, 1));
  const result = await ai.beats({ path: file });
  assert.ok(Math.abs(result.bpm - 120) <= 1, `bpm ${result.bpm}`);
  for (const b of result.beats) {
    assert.ok(Number.isInteger(b));
    assert.ok(Math.min(...truth.map((t) => Math.abs(t * 1e6 - b))) <= 20_000);
  }
  assert.ok(result.beats.length >= truth.length - 1);
});

test("removeBackground: image → PNG with alpha at the source size", LONG, async () => {
  const img = path.join(fixtures, "portrait.png");
  await ffmpeg(["-f", "lavfi", "-i", "color=c=0x3a6ea5:s=640x400:d=1", "-vf", "drawbox=x=250:y=150:w=140:h=250:color=0x6b4226:t=fill,drawbox=x=285:y=60:w=70:h=90:color=0xe0b090:t=fill", "-frames:v", "1", img]);
  const result = await ai.removeBackground({ path: img, kind: "image", start: 0, duration: 5_000_000 });
  assert.equal(result.sourceStart, 0);
  assert.equal(result.duration, null);
  assert.ok(result.path.endsWith(".png"));
  const s = (await probeJson(result.path)).streams[0];
  assert.deepEqual([s.codec_name, s.width, s.height, s.pix_fmt], ["png", 640, 400, "rgba"]);
});

test("removeBackground: video range → WebM VP9 with alpha, sound kept", LONG, async (t) => {
  const clip = path.join(fixtures, "clip.mp4");
  await ffmpeg([
    "-f", "lavfi", "-i", "testsrc2=s=640x360:r=25:d=3", "-f", "lavfi", "-i", "sine=f=330:d=3",
    "-vf", "drawbox=x='200+60*sin(t*2)':y=90:w=110:h=270:color=0x6b4226:t=fill",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", clip,
  ]);
  const progress = events.length;
  const started = Date.now();
  const result = await ai.removeBackground({ path: clip, kind: "video", start: 500_000, duration: 1_200_000 });
  const seconds = (Date.now() - started) / 1000;
  assert.equal(result.sourceStart, 0);
  assert.ok(Math.abs(result.duration - 1_200_000) <= 40_000, `${result.duration}`);
  const info = await probeJson(result.path);
  const v = info.streams.find((s) => s.codec_type === "video");
  const a = info.streams.find((s) => s.codec_type === "audio");
  assert.deepEqual([v.codec_name, v.width, v.height], ["vp9", 640, 360]);
  assert.equal((v.tags.alpha_mode || v.tags.ALPHA_MODE), "1");
  assert.equal(a && a.codec_name, "opus");
  assert.ok(Math.abs(Number(info.format.duration) - 1.2) < 0.1);
  // Decoded with libvpx the stream carries a real alpha plane.
  const { stdout } = await run(ffmpegPath, ["-v", "error", "-c:v", "libvpx-vp9", "-i", result.path, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"]);
  assert.equal(stdout.length, 640 * 360 * 4);
  let transparent = 0;
  for (let i = 3; i < stdout.length; i += 4) if (stdout[i] < 128) transparent += 1;
  assert.ok(transparent > 0 && transparent < 640 * 360, `transparent pixels: ${transparent}`);
  const frames = events.slice(progress).filter((e) => e.task === "removebg" && e.frame);
  assert.equal(frames.at(-1).frame, 30);
  t.diagnostic(`MODNet 640x360: ${(30 / seconds).toFixed(1)} fps end to end (incl. model load)`);
});

test("removeBackground 1080p benchmark", { ...LONG, skip: !process.env.OPENEDIT_AI_BENCH && "set OPENEDIT_AI_BENCH=1" }, async (t) => {
  const clip = path.join(fixtures, "hd.mp4");
  await ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=30:d=5", "-c:v", "libx264", "-pix_fmt", "yuv420p", clip]);
  const started = Date.now();
  await ai.removeBackground({ path: clip, kind: "video", start: 0, duration: 5_000_000 });
  t.diagnostic(`MODNet 1080p: ${(150 / ((Date.now() - started) / 1000)).toFixed(1)} fps end to end`);
});

test("reframe: keys stay inside the cover limits", LONG, async () => {
  const clip = path.join(fixtures, "wide.mp4");
  await ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=1280x720:r=25:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", clip]);
  const canvas = { width: 1080, height: 1920 };
  const result = await ai.reframe({ path: clip, start: 0, duration: 3_000_000, canvas, width: 1280, height: 720 });
  const contain = Math.min(1080 / 1280, 1920 / 720);
  const cover = Math.max(1080 / 1280, 1920 / 720);
  assert.ok(Math.abs(result.scale - cover / contain) < 1e-4);
  const xMax = (1280 * cover - 1080) / 1080;
  assert.ok(result.keys.length >= 1 && result.keys[0].t === 0);
  for (const k of result.keys) {
    assert.ok(Number.isInteger(k.t) && k.t >= 0 && k.t <= 3_000_000);
    assert.ok(Math.abs(k.x) <= xMax + 1e-6 && k.y === 0);
  }
  assert.equal(result.samples, 12);
});

test("saveRecording: WebM/Opus bytes → M4A with a duration", LONG, async () => {
  const webm = path.join(fixtures, "rec.webm");
  await ffmpeg(["-f", "lavfi", "-i", "sine=f=500:d=2", "-c:a", "libopus", "-f", "webm", webm]);
  const result = await ai.saveRecording(new Uint8Array(fs.readFileSync(webm)));
  assert.ok(result.path.endsWith(".m4a") && fs.existsSync(result.path));
  assert.ok(Math.abs(result.duration - 2_000_000) < 100_000, `${result.duration}`);
  assert.equal(fs.readdirSync(path.dirname(result.path)).filter((f) => f.startsWith("recording-") && f.endsWith(".webm")).length, 0);
  await assert.rejects(ai.saveRecording(new Uint8Array(0)), /empty/);
});

test("errors are clear", async () => {
  await assert.rejects(ai.tts({ text: "   " }), /Type some text/);
  await assert.rejects(ai.captions({ segments: [] }), /no audio/);
  await assert.rejects(ai.processAudio({ task: "explode", path: "/x.wav" }), /Unknown audio task/);
  await assert.rejects(ai.removeBackground({ path: path.join(fixtures, "missing.mp4"), kind: "video" }), /not found/);
});
