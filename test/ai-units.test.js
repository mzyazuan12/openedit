"use strict";
// Pure helpers of the AI services: ffmpeg argument builders, TTS text
// handling and voice parsing, noise-floor measurement, matte maths, worker
// pool, and the model downloader (with a fake fetch).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const ff = require("../src/main/ai/ffargs");
const tts = require("../src/main/ai/tts");
const { noiseFloorDb, basicSeparationGraph } = require("../src/main/ai/audio");
const { whisperArgs, findWhisperCli } = require("../src/main/ai/whisper-cpp");
const { smoothMatte, levels } = require("../src/main/ai/tasks/matte");
const { resampleTable, writeAlpha, modelSize, rgbToTensor } = require("../src/main/ai/tasks/frames");
const { trimSilence } = require("../src/main/ai/tasks/kokoro");
const { windowCuts } = require("../src/main/ai/tasks/asr-onnx");
const { createDownloader } = require("../src/main/ai/download");
const { createLane } = require("../src/main/ai/pool");
const { encodeWav } = require("../src/main/ai/util");
const { MODELS } = require("../src/main/ai/models");

const after = (args, flag) => args[args.indexOf(flag) + 1];

test("atempo chains stay inside 0.5..100 per filter", () => {
  assert.deepEqual(ff.atempoChain(1), []);
  assert.deepEqual(ff.atempoChain(2), ["atempo=2"]);
  assert.deepEqual(ff.atempoChain(0.25), ["atempo=0.5", "atempo=0.5"]);
  assert.deepEqual(ff.atempoChain(0.3), ["atempo=0.5", "atempo=0.6"]);
});

test("mixArgs reads each segment's source range and places it on the timeline", () => {
  const args = ff.mixArgs(
    [
      { path: "/a.mp4", start: 2_000_000, duration: 4_000_000, sourceStart: 10_000_000, speed: 1 },
      { path: "/b.wav", start: 5_000_000, duration: 2_000_000, sourceStart: 0, speed: 2 },
    ],
    { output: "/tmp/mix.wav", origin: 2_000_000, totalUs: 5_000_000 }
  );
  // Input 0: -ss 10 -t 4 -i /a.mp4 ; input 1: -t 4 (2 s at 2x) -i /b.wav
  const i0 = args.indexOf("/a.mp4");
  assert.deepEqual(args.slice(i0 - 5, i0 + 1), ["-ss", "10", "-t", "4", "-i", "/a.mp4"]);
  const i1 = args.indexOf("/b.wav");
  assert.deepEqual(args.slice(i1 - 3, i1 + 1), ["-t", "4", "-i", "/b.wav"]);
  const graph = after(args, "-filter_complex");
  assert.match(graph, /\[0:a:0\]aresample=16000,aformat=sample_fmts=fltp:channel_layouts=mono\[a0\]/);
  assert.match(graph, /\[1:a:0\]atempo=2,aresample=16000,.*adelay=48000S:all=1\[a1\]/);
  assert.match(graph, /\[a0\]\[a1\]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0\[mix\]/);
  assert.equal(after(args, "-ar"), "16000");
  assert.equal(after(args, "-ac"), "1");
  assert.equal(args.at(-1), "/tmp/mix.wav");
  assert.equal(args[args.lastIndexOf("-t")+1], "5");
  const one = ff.mixArgs([{ path: "/a.mp4", start: 0, duration: 1_000_000, sourceStart: 0, speed: 1, reverse: true }], { output: "o.wav" });
  assert.match(after(one, "-filter_complex"), /\[0:a:0\]areverse,aresample.*\[a0\];\[a0\]anull\[mix\]/);
});

test("frame decode/encode arguments", () => {
  const dec = ff.decodeFramesArgs({ path: "/v.mov", start: 1_500_000, duration: 2_000_000, fps: 29.97, width: 1920, height: 1080, pixFmt: "rgba" });
  assert.deepEqual(dec.slice(dec.indexOf("-ss"), dec.indexOf("-ss") + 6), ["-ss", "1.5", "-t", "2", "-i", "/v.mov"]);
  assert.equal(after(dec, "-vf"), "fps=29.97,scale=1920:1080:flags=bicubic,format=rgba");
  assert.deepEqual(dec.slice(-5), ["-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"]);
  const img = ff.decodeFramesArgs({ path: "/p.png", width: 10, height: 8, image: true, pixFmt: "rgb24" });
  assert.ok(img.includes("-frames:v") && !img.includes("-ss"));
  const enc = ff.encodeAlphaWebmArgs({ width: 1920, height: 1080, fps: 30, output: "/o.webm", audio: { path: "/v.mov", start: 1_500_000, duration: 2_000_000 }, durationUs: 2_000_000 });
  assert.equal(after(enc, "-c:v"), "libvpx-vp9");
  assert.equal(after(enc, "-pix_fmt"), "rgba"); // input
  assert.equal(enc[enc.lastIndexOf("-pix_fmt") + 1], "yuva420p"); // output keeps alpha
  assert.equal(after(enc, "-auto-alt-ref"), "0");
  assert.ok(enc.includes("1:a:0?") && after(enc, "-c:a") === "libopus");
  assert.equal(after(enc, "-s"), "1920x1080");
  const png = ff.encodePngArgs({ width: 4, height: 2, output: "/o.png" });
  assert.equal(after(png, "-c:v"), "png");
  assert.deepEqual(ff.workSize(3840, 2160), { width: 1920, height: 1080 });
  assert.deepEqual(ff.workSize(1081, 1921), { width: 1080, height: 1920 });
  assert.deepEqual(ff.workSize(641, 361), { width: 642, height: 362 });
});

test("denoise strength levels and loudness presets", () => {
  assert.equal(ff.denoiseAmount("low"), 0.35);
  assert.equal(ff.denoiseAmount("high"), 0.9);
  assert.equal(ff.denoiseAmount(0.2), 0.2);
  assert.equal(ff.denoiseAmount(7), 1);
  assert.equal(ff.loudnessTarget(), -23);
  assert.equal(ff.loudnessTarget("youtube"), -14);
  assert.equal(ff.loudnessTarget("TikTok"), -12);
  assert.equal(ff.loudnessTarget(-16), -16);
  assert.equal(ff.loudnessTarget(-90), -70);
  const measured = { input_i: "-30.20", input_tp: "-20.6", input_lra: "3.2", input_thresh: "-40.5", target_offset: "0.1" };
  assert.equal(ff.loudnormApplyFilter(-23, measured), "loudnorm=I=-23:TP=-1:LRA=7:measured_I=-30.20:measured_TP=-20.6:measured_LRA=3.2:measured_thresh=-40.5:offset=0.1:linear=true:print_format=summary");
  assert.match(ff.enhanceFilter(60, -45), /^highpass=f=80,afftdn=.*equalizer=f=250.*equalizer=f=3200.*acompressor=.*deesser/);
});

test("loudnorm and ebur128 output parsing", () => {
  const stderr = `[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-30.21",\n\t"input_tp" : "-20.63",\n\t"input_lra" : "0.00",\n\t"input_thresh" : "-40.21",\n\t"target_offset" : "0.02"\n}\n`;
  assert.equal(ff.parseLoudnormJson(stderr).input_i, "-30.21");
  const summary = "[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:         -23.0 LUFS\n    Threshold: -33.1 LUFS\n\n  Loudness range:\n    LRA:         1.2 LU\n\n  True peak:\n    Peak:       -2.1 dBFS\n";
  assert.deepEqual(ff.parseEbur128(summary), { integrated: -23, lra: 1.2, truePeak: -2.1 });
});

test("recording conversion and separation fallback graphs", () => {
  const args = ff.recordingArgs("/in.webm", "/out.m4a");
  assert.equal(after(args, "-c:a"), "aac");
  assert.equal(args.at(-1), "/out.m4a");
  assert.match(basicSeparationGraph("instrumental"), /0\.5\*c0-0\.5\*c1.*amix/);
  assert.match(basicSeparationGraph("vocals"), /0\.5\*c0\+0\.5\*c1,highpass/);
});

test("whisper-cli arguments and discovery", () => {
  const args = whisperArgs({ model: "/m.bin", input: "/a.wav", outBase: "/t/out", language: null, threads: 4 });
  assert.deepEqual(args, ["-m", "/m.bin", "-f", "/a.wav", "-l", "auto", "-t", "4", "-ojf", "-of", "/t/out", "-np", "-pp"]);
  assert.equal(after(whisperArgs({ model: "m", input: "i", outBase: "o", language: "fr" }), "-l"), "fr");
  assert.equal(findWhisperCli({ OPENEDIT_WHISPER_CLI: "" }), null);
  assert.equal(findWhisperCli({ OPENEDIT_WHISPER_CLI: "/nonexistent/whisper-cli" }), null);
});

test("TTS text is split into sentences and model-sized chunks", () => {
  assert.deepEqual(tts.splitSentences("Hi Mr. Smith. It costs 3.5 dollars! J. R. wrote it.").map((s) => s.text), ["Hi Mr. Smith.", "It costs 3.5 dollars!", "J. R. wrote it."]);
  assert.deepEqual(tts.splitSentences("你好。我很好！").map((s) => s.text), ["你好。", "我很好！"]);
  const chunks = tts.chunkText(`First line\nSecond sentence. ${"word ".repeat(120)}end.`, { maxChars: 200 });
  assert.equal(chunks[0].text, "First line");
  assert.equal(chunks[0].pause, 0.45); // line break
  assert.equal(chunks[1].pause, 0.25); // sentence end
  for (const c of chunks) assert.ok(c.text.length <= 200);
  assert.ok(chunks.length >= 4);
  assert.equal(tts.cleanText("Hello 👋🏽 **world** 👨‍👩‍👧!"), "Hello world !");
  assert.deepEqual(tts.chunkText("  🎉 ... "), []);
});

test("voice list: Kokoro first (default), say output parsed", () => {
  const k = tts.kokoroVoices();
  assert.equal(k.length, 28);
  assert.equal(k[0].id, tts.DEFAULT_VOICE);
  assert.deepEqual([...new Set(k.map((v) => v.group))], ["English (US)", "English (UK)"]);
  const say = tts.parseSayVoices("Albert              en_US    # Hello! My name is Albert.\nEddy (Spanish (Spain)) es_ES    # ¡Hola!\nbroken line\n");
  assert.deepEqual(say.map((v) => [v.id, v.language, v.group]), [["system:Albert", "en-US", "System voices"], ["system:Eddy (Spanish (Spain))", "es-ES", "System voices"]]);
  assert.deepEqual(tts.parseVoiceId("kokoro:bf_emma"), { engine: "kokoro", name: "bf_emma" });
  assert.deepEqual(tts.parseVoiceId("af_bella"), { engine: "kokoro", name: "af_bella" });
  assert.deepEqual(tts.parseVoiceId("system:Eddy (Spanish (Spain))"), { engine: "system", name: "Eddy (Spanish (Spain))" });
  assert.throws(() => tts.parseVoiceId("kokoro:nope"), /Unknown voice/);
});

test("noise floor is the level of the quiet parts", () => {
  const sr = 16000;
  const x = new Float32Array(sr * 4);
  for (let i = 0; i < x.length; i += 1) {
    const loud = i > sr && i < 3 * sr;
    x[i] = (loud ? 0.5 : 0.01) * Math.sin(i * 0.3);
  }
  const db = noiseFloorDb(x, sr);
  assert.ok(Math.abs(db - 20 * Math.log10(0.01 / Math.SQRT2)) < 0.5, `${db}`);
  assert.equal(noiseFloorDb(new Float32Array(sr), sr), null);
});

test("matte smoothing follows motion and calms flicker", () => {
  let state = smoothMatte(null, Float32Array.from([0, 1]));
  state = smoothMatte(state, Float32Array.from([0.1, 1]));
  assert.ok(state[0] > 0.06 && state[0] < 0.1); // small change: averaged
  state = smoothMatte(state, Float32Array.from([1, 0]));
  assert.ok(state[0] === 1 && state[1] === 0); // big change: followed at once
  assert.deepEqual(Array.from(levels(Float32Array.from([0.02, 0.5, 0.97]))).map((v) => +v.toFixed(3)), [0, 0.5, 1]);
});

test("alpha upsampling and tensor packing", () => {
  const rgba = new Uint8Array(4 * 4 * 4).fill(9);
  const matte = Float32Array.from([0, 1, 0, 1]); // 2x2
  writeAlpha(matte, 2, 2, rgba, 4, 4);
  const alpha = [];
  for (let i = 3; i < rgba.length; i += 4) alpha.push(rgba[i]);
  assert.deepEqual(alpha.slice(0, 4), [0, 64, 191, 255]);
  assert.equal(rgba[0], 9); // colour untouched
  const t = resampleTable(2, 4);
  assert.deepEqual(Array.from(t.i0), [0, 0, 0, 1]);
  assert.deepEqual(modelSize(1920, 1080), { width: 640, height: 352 });
  assert.deepEqual(modelSize(1080, 1920), { width: 352, height: 640 });
  const tensor = rgbToTensor(Uint8Array.from([255, 0, 128]), 1, 1, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
  assert.deepEqual(Array.from(tensor).map((v) => +v.toFixed(3)), [1, -1, 0.004]);
});

test("TTS silence trimming and ASR windows", () => {
  const sr = 1000;
  const x = new Float32Array(1000);
  x.fill(0.5, 400, 600);
  const trimmed = trimSilence(x, sr, 0.004, 0.03);
  assert.equal(trimmed.length, 200 + 60);
  const long = new Float32Array(16000 * 70).fill(0.2);
  long.fill(0, 16000 * 25, 16000 * 25 + 3200); // a pause at 25 s
  const cuts = windowCuts(long, 16000);
  assert.equal(cuts[0], 0);
  assert.equal(cuts.at(-1), long.length);
  assert.ok(Math.abs(cuts[1] / 16000 - 25.05) < 0.1, `${cuts[1] / 16000}`);
  for (let i = 1; i < cuts.length; i += 1) assert.ok(cuts[i] - cuts[i - 1] <= 28 * 16000);
});

test("WAV encoding header", () => {
  const wav = encodeWav(Float32Array.from([0, 1, -1]), 24000, 1);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(40), 6);
  assert.equal(wav.readInt16LE(46), 32767);
  assert.equal(wav.readInt16LE(48), -32768);
});

test("model registry is pinned, sized and permissively licensed", () => {
  for (const [key, m] of Object.entries(MODELS)) {
    assert.match(m.url, /^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\//, key);
    assert.ok(m.size > 1e6 && /^[0-9a-f]{64}$/.test(m.sha256), key);
    assert.ok(["MIT", "Apache-2.0"].includes(m.license), key);
  }
});

// Fake fetch serving `body`, honouring Range requests.
function fakeFetch(body, { failAfter = null, calls = [] } = {}) {
  return async (url, { headers = {} } = {}) => {
    calls.push({ url, range: headers.Range || null });
    const from = headers.Range ? Number(/bytes=(\d+)-/.exec(headers.Range)[1]) : 0;
    const slice = body.subarray(from);
    let sent = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (failAfter != null && calls.length === 1 && sent >= failAfter) return controller.error(new Error("socket hang up"));
        if (sent >= slice.length) return controller.close();
        const n = Math.min(1000, slice.length - sent);
        controller.enqueue(new Uint8Array(slice.subarray(sent, sent + n)));
        sent += n;
      },
    });
    return { ok: true, status: from ? 206 : 200, headers: new Map([["content-length", String(slice.length)]]), body: stream };
  };
}

test("downloader: progress, checksum, de-duplication, resume", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oe-dl-"));
  try {
    const body = crypto.randomBytes(25_000);
    const spec = { file: "m/model.bin", url: "https://example.invalid/model.bin", size: body.length, sha256: crypto.createHash("sha256").update(body).digest("hex"), label: "Test model" };
    const calls = [];
    const dl = createDownloader({ dir, fetchImpl: fakeFetch(body, { calls }) });
    const seen = [];
    const [a, b] = await Promise.all([dl.ensure(spec, (p) => seen.push(p.progress)), dl.ensure(spec)]);
    assert.equal(a, b);
    assert.equal(calls.length, 1); // shared download
    assert.ok(fs.readFileSync(a).equals(body));
    assert.equal(seen.at(-1), 1);
    assert.equal(await dl.ensure(spec), a);
    assert.equal(calls.length, 1); // cached

    // A dropped connection resumes from the partial file with a Range request.
    const calls2 = [];
    const spec2 = { ...spec, file: "m/model2.bin" };
    const dl2 = createDownloader({ dir, fetchImpl: fakeFetch(body, { failAfter: 10_000, calls: calls2 }) });
    const p2 = await dl2.ensure(spec2);
    assert.ok(fs.readFileSync(p2).equals(body));
    assert.equal(calls2.length, 2);
    assert.match(calls2[1].range, /^bytes=\d+-$/);

    // A bad checksum is rejected and the partial file removed.
    const spec3 = { ...spec, file: "m/model3.bin", sha256: "0".repeat(64) };
    await assert.rejects(createDownloader({ dir, fetchImpl: fakeFetch(body) }).ensure(spec3), /damaged/);
    assert.equal(fs.existsSync(path.join(dir, "m/model3.bin.part")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("worker lane runs jobs in order, relays progress, survives errors", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oe-pool-"));
  const file = path.join(dir, "w.js");
  fs.writeFileSync(
    file,
    `const parentPort = { on: (e, f) => process.on(e, f), postMessage: (m) => process.send(m) };
     parentPort.on("message", ({ id, type, payload }) => {
       if (type === "fail") return parentPort.postMessage({ id, error: { message: "nope" } });
       if (type === "crash") process.exit(3);
       parentPort.postMessage({ id, progress: { progress: 0.5 } });
       parentPort.postMessage({ id, result: payload * 2 });
     });`
  );
  try {
    const lane = createLane("test", { file, idleMs: 50 });
    const progress = [];
    const results = await Promise.all([lane.run("double", 1, (p) => progress.push(p.progress)), lane.run("double", 2)]);
    assert.deepEqual(results, [2, 4]);
    assert.deepEqual(progress, [0.5]);
    await assert.rejects(lane.run("fail", 0), /nope/);
    await assert.rejects(lane.run("crash", 0), /stopped unexpectedly/);
    assert.equal(await lane.run("double", 5), 10); // restarted
    await lane.terminate();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("noise reduction lowers steady noise, keeps the sound and its timing", () => {
  const { denoise } = require("../src/main/ai/spectral");
  const rate = 48000;
  const total = rate * 2;
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.06;
  const x = new Float32Array(total * 2);
  const tone = (i) => (i % rate > rate / 2 ? 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate) : 0);
  for (let i = 0; i < total; i += 1) {
    x[2 * i] = tone(i) + noise();
    x[2 * i + 1] = noise();
  }
  const y = denoise(x, 2, 0.6);
  assert.equal(y.length, x.length);
  const level = (a, channel, from, to) => {
    let sum = 0;
    for (let i = from; i < to; i += 1) sum += a[2 * i + channel] ** 2;
    return 10 * Math.log10(sum / (to - from));
  };
  assert.ok(level(y, 0, 60000, 68000) < level(x, 0, 60000, 68000) - 12, "noise between the tones drops");
  assert.ok(Math.abs(level(y, 0, 80000, 94000) - level(x, 0, 80000, 94000)) < 0.5, "the tone keeps its level");
  let error = 0;
  for (let i = 80000; i < 94000; i += 1) error += (y[2 * i] - tone(i)) ** 2;
  assert.ok(10 * Math.log10(error / 14000) < -35, "sample aligned with the source");
  assert.deepEqual([...denoise(new Float32Array(9000), 1, 0.6)].filter(Boolean), []);
});

test("words stamped with one time after a pause share the time around them", () => {
  const { cleanWords } = require("../src/main/ai/cues");
  const words = cleanWords([
    { start: 0, end: 500_000, text: "easy." },
    { start: 4_000_000, end: 4_000_000, text: "Um," },
    { start: 4_000_000, end: 4_080_000, text: "then" },
    { start: 4_080_000, end: 4_270_000, text: "we" },
  ]);
  assert.ok(words.every((w) => w.end - w.start >= 80_000), JSON.stringify(words));
  assert.ok(words.every((w, i) => !i || w.start >= words[i - 1].end));
  assert.equal(words[0].end, 500_000);
  assert.equal(words[3].start, 4_080_000);
  assert.ok(words[1].start > 3_600_000, "only a little of the pause is used");
});
