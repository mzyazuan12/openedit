"use strict";
// Real FFmpeg: the exporter's sequential decoder must return, for every output
// frame, the source frame a <video> element would show at that instant.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ffmpegPath, run } = require("../src/main/bins");
const { createDecoderPool, createExporter, freePath } = require("../src/main/export");
const A = require("../src/main/export-args");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "oe-dec-"));
const clip = path.join(root, "levels.mp4");
const W = 64;
const H = 48;
const pool = createDecoderPool();

// Frame n is flat grey with luma 16 + 2n, so a decoded picture names its frame.
test.before(async () => {
  await run(ffmpegPath, ["-hide_banner", "-v", "error", "-y", "-f", "lavfi", "-i", `color=black:size=${W}x${H}:rate=30:duration=3`,
    "-vf", "format=yuv420p,geq=lum='16+2*N':cb=128:cr=128", "-c:v", "libx264", "-g", "20", "-qp", "0",
    "-color_range", "tv", "-colorspace", "bt709", "-bf", "2", clip]);
});
test.after(() => {
  pool.closeAll();
  fs.rmSync(root, { recursive: true, force: true });
});

// Limited-range luma 16 + 2n decodes to RGB grey 2n × 255 / 219.
const frameNumber = (data) => Math.round((data[0] * 219) / 255 / 2);

async function read(startUs, rate, indices) {
  const { id } = await pool.open({ path: clip, start: startUs, rate, width: W, height: H, format: "rgba" });
  const out = [];
  for (const i of indices) {
    const frame = await pool.frame(id, i);
    assert.equal(frame.data.length, W * H * 4);
    out.push(frameNumber(frame.data));
  }
  pool.close(id);
  return out;
}

test("normal speed from the start and from the middle", async () => {
  assert.deepEqual(await read(0, 30, [0, 1, 2, 3, 40]), [0, 1, 2, 3, 40]);
  assert.deepEqual(await read(1_000_000, 30, [0, 1, 2, 10]), [30, 31, 32, 40]);
  // A time inside a frame shows that frame; frame times rounded down to µs too.
  assert.deepEqual(await read(1_020_000, 30, [0, 1]), [30, 31]);
  assert.deepEqual(await read(1_033_333, 30, [0, 1]), [31, 32]);
  assert.deepEqual(await read(2_500_000, 30, [0, 1]), [75, 76]);
});

test("speed changes the sampling step", async () => {
  // 2× clip on a 30 fps export: every other source frame.
  assert.deepEqual(await read(500_000, 15, [0, 1, 2, 3]), [15, 17, 19, 21]);
  // 0.5× clip: each source frame twice.
  assert.deepEqual(await read(500_000, 60, [0, 1, 2, 3, 4]), [15, 15, 16, 16, 17]);
});

test("past the end holds the last picture; going back is refused", async () => {
  assert.deepEqual(await read(2_900_000, 30, [0, 2, 3, 20]), [87, 89, 89, 89]);
  const { id } = await pool.open({ path: clip, start: 0, rate: 30, width: W, height: H, format: "rgba" });
  await pool.frame(id, 5);
  await assert.rejects(pool.frame(id, 1), /backwards/);
  assert.equal(frameNumber((await pool.frame(id, 5)).data), 5);
  assert.equal(pool.close(id), true);
  await assert.rejects(pool.frame(id, 6), /Unknown decoder/);
});

test("scaled output, missing files and closing by owner", async () => {
  const { id, format } = await pool.open({ path: clip, start: 0, rate: 30, width: 32, height: 24, owner: 7 });
  // A 4:2:0 source stays planar: one and a half bytes per pixel.
  assert.equal(format, "i420");
  assert.equal((await pool.frame(id, 0)).data.length, (32 * 24 * 3) / 2);
  pool.closeOwner(7);
  assert.equal(pool.sessions.size, 0);
  await assert.rejects(pool.open({ path: path.join(root, "nope.mp4"), rate: 30, width: 32, height: 24 }));
  await assert.rejects(pool.open({ path: "relative.mp4", rate: 30, width: 32, height: 24 }), /absolute/);
});

test("planar frames carry the same pictures", async () => {
  const { id, color } = await pool.open({ path: clip, start: 1_000_000, rate: 30, width: W, height: H });
  assert.deepEqual(color, { matrix: "bt709", range: "tv" });
  // The first byte is the luma the frame was made with.
  for (const i of [0, 1, 7]) assert.equal((await pool.frame(id, i)).data[0], 16 + 2 * (30 + i));
  pool.close(id);
  assert.equal(A.decodeFormat({ pixFmt: "yuv422p10le" }, 64, 48), "rgba");
  assert.equal(A.decodeFormat({ pixFmt: "yuv420p" }, 63, 48), "rgba");
  assert.equal(A.decodeFormat({ pixFmt: "yuv420p", alpha: true }, 64, 48), "i420a");
});

test("a unique export name never replaces an existing file", async () => {
  const file = path.join(root, "out.mp4");
  assert.equal(freePath(file), file);
  fs.writeFileSync(file, "x");
  assert.equal(freePath(file), path.join(root, "out (1).mp4"));
  const exporter = createExporter({ tmpRoot: root, log: () => {} });
  const project = { tracks: [{ segments: [{ start: 0, duration: 1_000_000 }] }], canvas: { width: 64, height: 48 } };
  const job = await exporter.start({ project, path: file, unique: true });
  assert.equal(job.path, path.join(root, "out (1).mp4"));
  await exporter.cancel(job.jobId);
});

test("alpha and 4444 variants encode with the pixel format they promise", () => {
  const env = { platform: "darwin", arch: "arm64", encoders: new Set(["hevc_videotoolbox", "prores_videotoolbox", "prores_ks", "libsvtav1"]) };
  const project = { tracks: [{ segments: [{ start: 0, duration: 1_000_000 }] }], canvas: { width: 1920, height: 1080 } };
  const build = (extra) => A.videoCodecArgs(A.normalizeExportOptions({ project, path: "/o/a.mov", ...extra }), env);
  const value = (r, flag) => r.args[r.args.indexOf(flag) + 1];
  assert.equal(value(build({ codec: "prores4444", alpha: false }), "-pix_fmt"), "yuv444p10le");
  assert.equal(value(build({ codec: "prores4444", alpha: true }), "-pix_fmt"), "yuva444p10le");
  assert.equal(value(build({ codec: "prores4444xq", alpha: false }), "-profile:v"), "5");
  for (const [codec, profile] of [["prores422", "standard"], ["prores422lt", "lt"], ["prores422hq", "hq"], ["prores422proxy", "proxy"]]) {
    const r = build({ codec });
    assert.equal(r.encoder, "prores_videotoolbox");
    assert.equal(value(r, "-profile:v"), profile);
  }
  const hevc = build({ codec: "hevc", alpha: true });
  assert.equal(value(hevc, "-pix_fmt"), "bgra");
  assert.ok(Number(value(hevc, "-alpha_quality")) > 0);
  assert.throws(() => build({ codec: "h264", alpha: true }), /no alpha/);
  assert.throws(() => build({ codec: "hevc", alpha: true, format: "mp4", path: "/o/a.mp4" }), /mov/);
  assert.throws(() => build({ codec: "av1", format: "mov" }), /cannot be written/);
  const av1 = A.videoCodecArgs(A.normalizeExportOptions({ project, path: "/o/a.mp4", codec: "av1", bitrate: 6000 }), env);
  assert.equal(av1.encoder, "libsvtav1");
  assert.equal(value(av1, "-b:v"), "6000k");
});

test("rate control: CBR, ABR and VBR", () => {
  const env = { platform: "linux", encoders: new Set(["libx264"]) };
  const project = { tracks: [{ segments: [{ start: 0, duration: 1_000_000 }] }], canvas: { width: 1920, height: 1080 } };
  const build = (rc, e = env) => A.videoCodecArgs(A.normalizeExportOptions({ project, path: "/o/a.mp4", bitrate: { mode: "custom", kbps: 8000, rc } }), e).args;
  assert.ok(build("cbr").includes("nal-hrd=cbr"));
  assert.ok(build("cbr").includes("-minrate"));
  assert.ok(!build("abr").includes("-maxrate"));
  assert.ok(build("vbr").includes("-maxrate"));
  const mac = { platform: "darwin", arch: "arm64", encoders: new Set(["h264_videotoolbox"]) };
  assert.ok(build("cbr", mac).includes("-constant_bit_rate"));
  assert.throws(() => build("xyz"), /rate control/);
});

test("colour matrix follows the tag, else the picture size", () => {
  assert.deepEqual(A.sourceColor({ colorSpace: "smpte170m", height: 1080 }), { matrix: "bt601", range: "tv" });
  assert.deepEqual(A.sourceColor({ height: 1080, width: 1920 }), { matrix: "bt709", range: "tv" });
  assert.deepEqual(A.sourceColor({ height: 480, width: 640, pixFmt: "yuvj420p" }), { matrix: "bt601", range: "pc" });
});
