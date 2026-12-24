"use strict";
// Real FFmpeg run: generate a clip, probe, thumbnails, waveform, proxy, and export.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ffmpegPath, run } = require("../src/main/bins");
const { createMedia } = require("../src/main/media");
const { createExporter } = require("../src/main/export");
const { probeFile, probeJson } = require("../src/main/probe");
const { pathFromUrl } = require("../src/main/protocol");

const W = 320;
const H = 240;
const FPS = 30;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "oe-int-"));
const clip = path.join(root, "clip.mp4");
const media = createMedia({ cacheDir: path.join(root, "cache") });

const project = {
  format: "openedit-project",
  fps: FPS,
  canvas: { width: W, height: H, ratio: "4:3" },
  tracks: [{ id: "t", kind: "video", main: true, segments: [{ id: "s", start: 0, duration: 2_000_000 }] }],
};

function rgbaFrame(i) {
  const buf = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const o = (y * W + x) * 4;
      buf[o] = (x + i * 4) & 255;
      buf[o + 1] = (y * 2) & 255;
      buf[o + 2] = (i * 8) & 255;
      buf[o + 3] = 255;
    }
  }
  return buf;
}

function sine(seconds, sampleRate = 48000, channels = 2) {
  const n = Math.round(seconds * sampleRate);
  const out = new Float32Array(n * channels);
  for (let i = 0; i < n; i += 1) {
    const v = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    for (let c = 0; c < channels; c += 1) out[i * channels + c] = v;
  }
  return out;
}

async function exportClip(extra, { audio = true, events = [] } = {}) {
  const exporter = createExporter({ tmpRoot: root, emit: (ch, p) => events.push([ch, p]) });
  const { jobId, path: outPath, frames } = await exporter.start({ project, width: W, height: H, fps: FPS, ...extra });
  const job = exporter.job(jobId);
  if (!job.audioOnly) for (let i = 0; i < frames; i += 1) await exporter.frame(jobId, rgbaFrame(i));
  if (audio) await exporter.audio(jobId, sine(2), 48000, 2);
  const result = await exporter.finish(jobId);
  assert.equal(result.path, outPath);
  assert.equal(exporter.jobs.size, 0);
  return { outPath, frames, events };
}

test.before(async () => {
  await run(ffmpegPath, ["-hide_banner", "-v", "error", "-y",
    "-f", "lavfi", "-i", `testsrc=size=${W}x${H}:rate=${FPS}:duration=2`,
    "-f", "lavfi", "-i", "sine=frequency=440:duration=2:sample_rate=48000",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", clip]);
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test("probe the generated clip", async () => {
  const m = await media.probe(clip);
  assert.equal(m.kind, "video");
  assert.equal(m.width, W);
  assert.equal(m.height, H);
  assert.equal(m.fps, FPS);
  assert.equal(m.hasAudio, true);
  assert.ok(Math.abs(m.duration - 2_000_000) < 100_000, `duration ${m.duration}`);
  assert.equal(m.size, fs.statSync(clip).size);
  assert.equal(m.needsProxy, false);
  const [a] = await media.importPaths([path.join(root, "nope.mp4")]);
  assert.ok(a.error);
});

test("thumbnails: evenly spaced JPEGs, cached and de-duplicated", async () => {
  const [a, b] = await Promise.all([media.thumbnails(clip, { count: 4, height: 60 }), media.thumbnails(clip, { count: 4, height: 60 })]);
  assert.equal(a.length, 4);
  assert.deepEqual(a, b);
  const files = a.map(pathFromUrl);
  for (const f of files) {
    const data = fs.readFileSync(f);
    assert.ok(data.subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), "JPEG magic");
  }
  const info = await probeJson(files[0]);
  assert.equal(info.streams[0].height, 60);
  assert.equal(info.streams[0].width, 80);
  // Frames differ (testsrc moves), so they are not all the same picture.
  assert.notDeepEqual(fs.readFileSync(files[0]), fs.readFileSync(files[3]));
  const mtime = fs.statSync(files[0]).mtimeMs;
  await media.thumbnails(clip, { count: 4, height: 60 });
  assert.equal(fs.statSync(files[0]).mtimeMs, mtime, "served from cache");
});

test("waveform peaks", async () => {
  const w = await media.waveform(clip, { peaksPerSecond: 50 });
  assert.equal(w.peaksPerSecond, 50);
  assert.ok(Math.abs(w.peaks.length - 100) <= 3, `peaks ${w.peaks.length}`);
  // lavfi sine has amplitude 1/8 (AAC + resampling overshoot a little).
  const median = w.peaks.slice().sort((x, y) => x - y)[w.peaks.length >> 1];
  assert.ok(median > 0.1 && median < 0.17, `median ${median}`);
  assert.ok(w.peaks.every((p) => p >= 0 && p <= 1));
  const cached = fs.readdirSync(media.dirs.waveforms);
  assert.equal(cached.length, 1);
  assert.deepEqual(await media.waveform(clip, { peaksPerSecond: 50 }), w);
});

test("proxy: original returned for playable files, H.264 made for others", async () => {
  assert.deepEqual(await media.proxy(clip), { path: clip, proxied: false });
  const odd = path.join(root, "odd.avi");
  await run(ffmpegPath, ["-hide_banner", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=640x480:rate=25:duration=1", "-c:v", "mpeg4", odd]);
  const m = await media.probe(odd);
  assert.equal(m.needsProxy, true);
  const [p1, p2] = await Promise.all([media.proxy(odd), media.proxy(odd)]);
  assert.deepEqual(p1, p2);
  assert.equal(p1.proxied, true);
  const pm = await probeFile(p1.path);
  assert.equal(pm.videoCodec, "h264");
  assert.equal(pm.pixFmt, "yuv420p");
  assert.equal(pm.width, 640);
});

test("export H.264 mp4 with audio from synthetic RGBA frames", async () => {
  const events = [];
  const { outPath, frames } = await exportClip({ path: path.join(root, "out", "movie.mp4") }, { events });
  assert.equal(frames, 60);
  const m = await probeFile(outPath);
  assert.equal(m.width, W);
  assert.equal(m.height, H);
  assert.equal(m.hasAudio, true);
  assert.equal(m.videoCodec, "h264");
  assert.equal(m.audioCodec, "aac");
  assert.ok(Math.abs(m.duration - 2_000_000) < 100_000, `duration ${m.duration}`);
  const info = await probeJson(outPath);
  assert.equal(Number(info.streams.find((s) => s.codec_type === "video").nb_frames), 60);
  const last = events.at(-1)[1];
  assert.equal(last.done, true);
  assert.equal(last.path, outPath);
  assert.equal(last.frame, 60);
  assert.equal(last.frames, 60);
  assert.equal(last.error, null);
  assert.ok(events.every(([ch]) => ch === "export:progress"));
  assert.deepEqual(fs.readdirSync(path.dirname(outPath)), ["movie.mp4"], "no partial files left");
});

test("export other formats: ProRes mov, VP9 webm, GIF, MP3, WAV", async () => {
  const cases = [
    [{ path: path.join(root, "p.mov"), codec: "prores422" }, (m) => { assert.equal(m.videoCodec, "prores"); assert.equal(m.audioCodec, "pcm_s16le"); }],
    [{ path: path.join(root, "v.webm"), codec: "vp9", bitrate: 800 }, (m) => { assert.equal(m.videoCodec, "vp9"); assert.equal(m.audioCodec, "opus"); }],
    [{ path: path.join(root, "a.gif"), format: "gif", fps: 10 }, (m) => { assert.equal(m.videoCodec, "gif"); assert.equal(m.hasAudio, false); }, false],
    [{ path: path.join(root, "a.mp3"), audioOnly: true, format: "mp3" }, (m) => { assert.equal(m.kind, "audio"); assert.equal(m.audioCodec, "mp3"); }],
    [{ path: path.join(root, "a.wav"), format: "wav" }, (m) => { assert.equal(m.kind, "audio"); assert.equal(m.audioCodec, "pcm_s16le"); assert.equal(m.channels, 2); }],
  ];
  for (const [opts, check, audio = true] of cases) {
    const { outPath } = await exportClip(opts, { audio });
    const m = await probeFile(outPath);
    check(m);
    assert.ok(Math.abs(m.duration - 2_000_000) < 150_000, `${path.basename(outPath)} duration ${m.duration}`);
  }
});

test("cancel kills ffmpeg and removes partial output", async () => {
  const events = [];
  const exporter = createExporter({ tmpRoot: root, emit: (ch, p) => events.push(p) });
  const outPath = path.join(root, "cancel", "c.mp4");
  const { jobId } = await exporter.start({ project, path: outPath, width: W, height: H, fps: FPS });
  for (let i = 0; i < 5; i += 1) await exporter.frame(jobId, rgbaFrame(i));
  const tmpDir = exporter.jobs.get(jobId).tmpDir;
  assert.equal(await exporter.cancel(jobId), true);
  assert.equal(fs.existsSync(outPath), false);
  assert.equal(fs.existsSync(tmpDir), false);
  assert.deepEqual(fs.readdirSync(path.dirname(outPath)), []);
  assert.equal(events.at(-1).cancelled, true);
  assert.equal(events.at(-1).done, true);
  assert.throws(() => exporter.job(jobId), /Unknown export job/);
  await assert.rejects(exporter.frame(jobId, rgbaFrame(0)), /Unknown export job/);
});

test("bad frame size is rejected; window closing fails the job", async () => {
  let closed = 0;
  const exporter = createExporter({ tmpRoot: root, openWindow: () => ({ close: () => (closed += 1) }) });
  const { jobId } = await exporter.start({ project, path: path.join(root, "bad.mp4"), width: W, height: H, fps: FPS });
  await assert.rejects(exporter.frame(jobId, new Uint8Array(10)), /expected 307200/);
  exporter.windowGone(jobId);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(exporter.jobs.size, 0);
  assert.equal(fs.existsSync(path.join(root, "bad.mp4")), false);
});
