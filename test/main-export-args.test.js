"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../src/main/export-args");

const project = {
  format: "openedit-project",
  fps: 30,
  canvas: { width: 1920, height: 1080, ratio: "16:9" },
  tracks: [{ id: "t", kind: "video", main: true, segments: [{ start: 0, duration: 4_000_000 }, { start: 4_000_000, duration: 6_000_000 }] }],
};
const ALL = new Set(["libx264", "h264_videotoolbox", "hevc_videotoolbox", "libx265", "prores_ks", "libvpx-vp9", "ffv1"]);
const MAC_ARM = { platform: "darwin", arch: "arm64", encoders: ALL };
const MAC_X64 = { platform: "darwin", arch: "x64", encoders: ALL };
const LINUX = { platform: "linux", arch: "x64", encoders: ALL };

const opts = (extra) => A.normalizeExportOptions({ project, path: "/out/movie.mp4", ...extra });
const after = (args, flag) => args[args.indexOf(flag) + 1];

test("defaults: mp4 / h264 / canvas size / whole project", () => {
  const o = opts({});
  assert.equal(o.format, "mp4");
  assert.equal(o.codec, "h264");
  assert.equal(o.width, 1920);
  assert.equal(o.height, 1080);
  assert.equal(o.fps, 30);
  assert.deepEqual(o.range, { start: 0, end: 10_000_000 });
  assert.equal(o.duration, 10_000_000);
  assert.equal(o.frames, 300);
  assert.deepEqual(o.bitrate, { mode: "recommended" });
  assert.equal(o.audioOnly, false);
});

test("range, odd sizes and NTSC fps", () => {
  const o = opts({ range: { start: 1_000_000, end: 3_000_000 }, width: 1279, height: 721, fps: 29.97 });
  assert.equal(o.duration, 2_000_000);
  assert.equal(o.frames, 60);
  assert.equal(o.width, 1278);
  assert.equal(o.height, 720);
  assert.equal(A.fpsRational(29.97), "30000/1001");
  assert.equal(A.fpsRational(25), "25");
});

test("format/codec inference and extension fixing", () => {
  assert.equal(opts({ codec: "prores" }).format, "mov");
  assert.equal(opts({ codec: "prores" }).path, "/out/movie.mov");
  assert.equal(opts({ codec: "vp9" }).path, "/out/movie.webm");
  assert.equal(A.normalizeExportOptions({ project, path: "/out/clip.mov" }).format, "mov");
  assert.equal(A.normalizeExportOptions({ project, path: "/out/noext", format: "gif" }).path, "/out/noext.gif");
  assert.equal(opts({ codec: "h265", format: "mov" }).codec, "hevc");
  const audio = opts({ audioOnly: true, format: "mp3" });
  assert.equal(audio.audioOnly, true);
  assert.equal(audio.path, "/out/movie.mp3");
  assert.equal(audio.frames, 0);
  assert.equal(opts({ format: "flac" }).audioOnly, true);
});

test("validation errors", () => {
  assert.throws(() => opts({ codec: "prores", format: "mp4" }), /cannot be written/);
  assert.throws(() => opts({ codec: "divx" }), /Unsupported codec/);
  assert.throws(() => A.normalizeExportOptions({ project, path: "relative.mp4" }), /absolute/);
  assert.throws(() => A.normalizeExportOptions({ path: "/a.mp4" }), /needs a project/);
  assert.throws(() => opts({ range: { start: 5, end: 5 } }), /empty/);
  assert.throws(() => opts({ fps: 0.5 }), /fps/);
  assert.throws(() => opts({ width: 9000 }), /size/);
  assert.throws(() => opts({ audioOnly: true, format: "mp4", path: "/out/a.mp4" }), /Audio-only/);
  assert.throws(() => opts({ bitrate: "ultra" }), /bitrate/);
  assert.throws(() => opts({ bitrate: 5 }), /between/);
});

test("bitrate modes", () => {
  assert.deepEqual(A.normalizeBitrate("low"), { mode: "low" });
  assert.deepEqual(A.normalizeBitrate(8000), { mode: "custom", kbps: 8000 });
  assert.deepEqual(A.normalizeBitrate("12000"), { mode: "custom", kbps: 12000 });
  assert.deepEqual(A.normalizeBitrate({ mode: "custom", kbps: 2500 }), { mode: "custom", kbps: 2500 });
  assert.deepEqual(A.normalizeBitrate({ mode: "high" }), { mode: "high" });
  const rec = A.recommendedKbps("h264", 1920, 1080, 30);
  assert.ok(rec > 6000 && rec < 10000, `1080p30 recommended ${rec}`);
  assert.equal(A.videoKbps(opts({ bitrate: "high" })), rec * 2);
});

test("frame encoder input is raw RGBA from stdin", () => {
  const { args } = A.frameEncoderArgs(opts({ fps: 29.97 }), "/tmp/v.mp4", MAC_ARM);
  assert.deepEqual(args.slice(args.indexOf("-f"), args.indexOf("-i") + 2), ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", "1920x1080", "-r", "30000/1001", "-i", "-"]);
  assert.equal(args.at(-1), "/tmp/v.mp4");
  assert.equal(args.at(-2), "mp4");
  assert.ok(args.includes("-an"));
});

test("H.264: VideoToolbox quality on Apple Silicon, bitrate on Intel, x264 CRF elsewhere", () => {
  let r = A.videoCodecArgs(opts({}), MAC_ARM);
  assert.equal(r.encoder, "h264_videotoolbox");
  assert.equal(after(r.args, "-q:v"), "65");
  assert.equal(after(r.args, "-pix_fmt"), "yuv420p");
  assert.equal(after(r.args, "-colorspace"), "bt709");
  r = A.videoCodecArgs(opts({ bitrate: "low" }), MAC_ARM);
  assert.equal(after(r.args, "-q:v"), "50");
  r = A.videoCodecArgs(opts({ bitrate: 5000 }), MAC_ARM);
  assert.equal(after(r.args, "-b:v"), "5000k");
  assert.equal(after(r.args, "-maxrate"), "7500k");
  assert.ok(!r.args.includes("-q:v"));
  r = A.videoCodecArgs(opts({}), MAC_X64);
  assert.equal(after(r.args, "-b:v"), `${A.recommendedKbps("h264", 1920, 1080, 30)}k`);
  r = A.videoCodecArgs(opts({ bitrate: "high" }), LINUX);
  assert.equal(r.encoder, "libx264");
  assert.equal(after(r.args, "-crf"), "16");
  assert.equal(after(r.args, "-preset"), "fast");
  r = A.videoCodecArgs(opts({}), { platform: "darwin", arch: "arm64", encoders: new Set(["libx264"]) });
  assert.equal(r.encoder, "libx264");
});

test("HEVC: videotoolbox with hvc1 tag; libx265 off mac", () => {
  let r = A.videoCodecArgs(opts({ codec: "hevc" }), MAC_ARM);
  assert.equal(r.encoder, "hevc_videotoolbox");
  assert.equal(after(r.args, "-tag:v"), "hvc1");
  r = A.videoCodecArgs(opts({ codec: "hevc", bitrate: 9000 }), LINUX);
  assert.equal(r.encoder, "libx265");
  assert.equal(after(r.args, "-tag:v"), "hvc1");
  assert.equal(after(r.args, "-b:v"), "9000k");
  assert.throws(() => A.videoCodecArgs(opts({ codec: "hevc" }), { platform: "linux", encoders: new Set(["libx264"]) }), /No HEVC/);
});

test("ProRes 422 / 4444", () => {
  let r = A.videoCodecArgs(opts({ codec: "prores422" }), MAC_ARM);
  assert.equal(r.encoder, "prores_ks");
  assert.equal(after(r.args, "-profile:v"), "2");
  assert.equal(after(r.args, "-pix_fmt"), "yuv422p10le");
  r = A.videoCodecArgs(opts({ codec: "prores4444" }), MAC_ARM);
  assert.equal(after(r.args, "-profile:v"), "4");
  assert.equal(after(r.args, "-pix_fmt"), "yuva444p10le");
  const { args } = A.frameEncoderArgs(opts({ codec: "prores4444" }), "/tmp/v.mov", MAC_ARM);
  assert.equal(args.at(-2), "mov");
});

test("VP9 constrained quality and custom bitrate", () => {
  let r = A.videoCodecArgs(opts({ codec: "vp9" }), LINUX);
  assert.equal(r.encoder, "libvpx-vp9");
  assert.equal(after(r.args, "-crf"), "32");
  assert.equal(after(r.args, "-b:v"), "0");
  r = A.videoCodecArgs(opts({ codec: "vp9", bitrate: 3000 }), LINUX);
  assert.equal(after(r.args, "-b:v"), "3000k");
  assert.ok(!r.args.includes("-crf"));
});

test("GIF: lossless intermediate then palettegen + paletteuse", () => {
  const o = opts({ format: "gif", width: 480, height: 270, fps: 15 });
  const { args, encoder } = A.frameEncoderArgs(o, "/tmp/frames.mkv", MAC_ARM);
  assert.equal(encoder, "ffv1");
  assert.equal(args.at(-2), "matroska");
  const p1 = A.gifPaletteArgs("/tmp/frames.mkv", "/tmp/p.png");
  assert.match(after(p1, "-vf"), /^palettegen/);
  const p2 = A.gifEncodeArgs("/tmp/frames.mkv", "/tmp/p.png", "/out/a.gif");
  assert.match(after(p2, "-lavfi"), /paletteuse/);
  assert.equal(after(p2, "-loop"), "0");
  assert.equal(after(p2, "-f"), "gif");
});

test("mux: copies video, encodes audio per container, trims audio to the range", () => {
  const audio = { file: "/tmp/a.f32", sampleRate: 48000, channels: 2 };
  let args = A.muxArgs(opts({}), "/tmp/v.mp4", audio, "/out/p");
  assert.equal(after(args, "-c:v"), "copy");
  assert.equal(after(args, "-c:a"), "aac");
  assert.equal(after(args, "-b:a"), "192k");
  assert.equal(after(args, "-t"), "10.000000");
  assert.deepEqual(args.slice(args.indexOf("f32le") - 1, args.indexOf("f32le") + 5), ["-f", "f32le", "-ar", "48000", "-ac", "2"]);
  assert.equal(after(args, "-movflags"), "+faststart");
  assert.equal(args.at(-2), "mp4");
  args = A.muxArgs(opts({ codec: "vp9" }), "/tmp/v.webm", audio, "/out/p");
  assert.equal(after(args, "-c:a"), "libopus");
  assert.equal(after(args, "-ar"), "48000");
  args = A.muxArgs(opts({ codec: "prores422" }), "/tmp/v.mov", audio, "/out/p");
  assert.equal(after(args, "-c:a"), "pcm_s16le");
  args = A.muxArgs(opts({}), "/tmp/v.mp4", null, "/out/p");
  assert.ok(!args.includes("-c:a"));
  assert.ok(!args.includes("1:a:0"));
});

test("audio-only formats", () => {
  const audio = { file: "/tmp/a.f32", sampleRate: 44100, channels: 2 };
  const build = (extra) => {
    const o = opts({ audioOnly: true, ...extra });
    return A.audioOnlyArgs(o, audio, "/out/p");
  };
  let args = build({ format: "mp3" });
  assert.equal(after(args, "-c:a"), "libmp3lame");
  assert.equal(after(args, "-b:a"), "192k");
  assert.equal(args.at(-2), "mp3");
  assert.equal(after(build({ format: "mp3", bitrate: "high" }), "-b:a"), "320k");
  assert.equal(after(build({ format: "mp3", bitrate: 999 }), "-b:a"), "320k");
  args = build({ format: "wav" });
  assert.equal(after(args, "-c:a"), "pcm_s16le");
  assert.equal(after(build({ format: "wav", bitrate: "high" }), "-c:a"), "pcm_s24le");
  args = build({ format: "aac" });
  assert.equal(after(args, "-c:a"), "aac");
  assert.equal(args.at(-2), "ipod");
  args = A.audioOnlyArgs(A.normalizeExportOptions({ project, path: "/out/a.aac", audioOnly: true }), audio, "/out/p");
  assert.equal(args.at(-2), "adts");
  args = build({ format: "flac" });
  assert.equal(after(args, "-c:a"), "flac");
  assert.ok(args.includes("-vn"));
});
