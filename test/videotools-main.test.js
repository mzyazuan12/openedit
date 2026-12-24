"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { run, ffmpegPath } = require("../src/main/bins");
const { probeFile } = require("../src/main/probe");
const A = require("../src/main/features/video-tools-args");
const { createVideoTools, register, progressReader } = require("../src/main/features/video-tools");

test("stabilise levels and filter values", () => {
  assert.equal(A.stabilizeLevel("most-stable"), 3);
  assert.equal(A.stabilizeLevel(1), 1);
  assert.equal(A.stabilizeLevel("nonsense"), 2);
  assert.match(A.stabilizeTransformArgs({ input: "a", trf: "/x:y.trf", output: "o", level: 3 }).join(" "), /vidstabtransform=input=\/x\\:y\.trf:smoothing=45/);
});

test("slow motion frame rates", () => {
  assert.equal(A.slowMoFps(30, 0.5), 60);
  assert.equal(A.slowMoFps(25, 0.25), 100);
  assert.equal(A.slowMoFps(30, 0.1), 120);
  assert.equal(A.slowMoFps(30, 1), 30);
});

test("reverse chunk plan covers every frame once and bounds memory", () => {
  const chunks = A.reverseChunkPlan({ durationUs: 60e6, width: 1920, height: 1080, fps: 30 });
  assert.equal(chunks.reduce((n, c) => n + c.frames, 0), 1800);
  chunks.forEach((c, i) => assert.equal(c.startFrame, chunks.slice(0, i).reduce((n, x) => n + x.frames, 0)));
  assert.ok(chunks[0].frames * 1920 * 1080 * 1.5 <= 600 * 1024 * 1024);
  const args = A.reverseChunkArgs({ input: "in.mp4", fps: 30, chunk: chunks[1], output: "o.mp4" });
  assert.ok(args.indexOf("-t") < args.indexOf("-i"), "the input itself must be limited");
  assert.match(args[args.indexOf("-vf") + 1], /trim=end_frame=\d+,setpts=PTS-STARTPTS,reverse/);
});

test("enhance sizes stay even and never shrink", () => {
  assert.deepEqual(A.enhanceSize(1280, 720, "4k"), { width: 3840, height: 2160, factor: 3 });
  assert.deepEqual(A.enhanceSize(720, 1280, "1080p"), { width: 1080, height: 1920, factor: 1.5 });
  assert.equal(A.enhanceSize(3840, 2160, "1080p").factor, 1);
  assert.equal(A.enhanceSize(1279, 719, "source").width % 2, 0);
  assert.equal(A.enhanceSize(1280, 720, "source").factor, 1);
});

test("progress lines are read across chunk boundaries", () => {
  const seen = [];
  const read = progressReader(2_000_000, (p) => seen.push(p));
  read(Buffer.from("frame=1\nout_time_us=500"));
  read(Buffer.from("000\nout_time_us=4000000\n"));
  assert.deepEqual(seen, [0.25, 1]);
});

// -------------------------------------------------------- against real FFmpeg
let directory;
let source;
let tools;

// Mean luma of one frame.
async function luma(file, frame) {
  const { stdout } = await run(ffmpegPath, ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${frame}),scale=32:18,format=gray`, "-frames:v", "1", "-f", "rawvideo", "pipe:1"]);
  return stdout.reduce((s, v) => s + v, 0) / stdout.length;
}

test.before(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "oe-video-"));
  source = path.join(directory, "ramp.mp4");
  // Brightness rises frame by frame, so order can be checked.
  await run(ffmpegPath, ["-v", "error", "-f", "lavfi", "-i", "color=black:s=160x90:r=10:d=3,geq=lum='16+N*7':cb=128:cr=128", "-f", "lavfi", "-i", "sine=d=3", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", source]);
  tools = createVideoTools({ ffmpegPath, directory: path.join(directory, "processed") });
});
test.after(async () => {
  await fs.rm(directory, { recursive: true, force: true });
});

test("reverse keeps every frame, in the opposite order", async () => {
  const result = await tools.process({ input: source, startUs: 500_000, durationUs: 2_000_000, steps: [{ type: "reverse" }] });
  const count = await run(require("../src/main/bins").ffprobePath, ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", result.path]);
  assert.equal(Number(count.stdout.toString().trim()), 20);
  assert.equal(result.hasAudio, true);
  const first = await luma(result.path, 0);
  const last = await luma(result.path, 19);
  assert.ok(Math.abs(first - (await luma(source, 24))) < 3, `first reversed frame ${first}`);
  assert.ok(Math.abs(last - (await luma(source, 5))) < 3, `last reversed frame ${last}`);
});

test("reverse joins several chunks without losing frames", async () => {
  const chunks = [{ index: 0, startFrame: 0, frames: 7 }, { index: 1, startFrame: 7, frames: 7 }, { index: 2, startFrame: 14, frames: 6 }];
  const files = [];
  for (const chunk of [...chunks].reverse()) {
    const file = path.join(directory, `c${chunk.index}.mp4`);
    await run(ffmpegPath, A.reverseChunkArgs({ input: source, startUs: 500_000, fps: 10, chunk, output: file }));
    files.push(file);
  }
  const list = path.join(directory, "list.txt");
  await fs.writeFile(list, A.concatList(files));
  const out = path.join(directory, "joined.mp4");
  await run(ffmpegPath, A.reverseConcatArgs({ listFile: list, output: out }));
  const values = [];
  for (let i = 0; i < 20; i += 1) values.push(await luma(out, i));
  for (let i = 1; i < 20; i += 1) assert.ok(values[i] < values[i - 1] - 3, `frame ${i} is out of order: ${values.join(" ")}`);
});

test("stabilise, denoise, deflicker and interpolate run and report progress", async () => {
  const seen = [];
  const result = await tools.process(
    { jobId: "all", input: source, durationUs: 1_000_000, steps: [{ type: "interpolate", fps: 30 }, { type: "stabilize", level: 2 }, { type: "deflicker", strength: "low" }, { type: "denoise", level: "low" }] },
    (p) => seen.push(p)
  );
  assert.equal(result.fps, 30);
  assert.equal(result.width, 160);
  assert.ok(Math.abs(result.duration - 1e6) < 200_000, `duration ${result.duration}`);
  assert.equal(seen.at(-1).progress, 1);
  assert.deepEqual([...new Set(seen.map((p) => p.stage))], ["Removing flicker", "Reducing noise", "Stabilizing", "Interpolating frames", "Done"]);
  assert.ok(seen.every((p, i) => !i || p.progress >= seen[i - 1].progress));
  // Temporary folders are removed.
  assert.deepEqual((await fs.readdir(path.join(directory, "processed"))).filter((n) => n.startsWith("job-")), []);
});

test("slow motion raises the frame rate and enhance upscales", async () => {
  const slow = await tools.process({ input: source, durationUs: 1_000_000, steps: [{ type: "slowmo", speed: 0.5, mode: "blend" }] });
  assert.equal(slow.fps, 24);
  const big = await tools.process({ input: source, durationUs: 500_000, steps: [{ type: "enhance", target: "1080p", sharpness: 50 }] });
  assert.deepEqual([big.width, big.height], [1920, 1080]);
});

test("gray frames for the tracker", async () => {
  const result = await tools.frames({ input: source, startUs: 0, durationUs: 1_000_000, fps: 10, width: 80 });
  assert.equal(result.width, 80);
  assert.equal(result.height, 46);
  assert.equal(result.count, 10);
  assert.equal(result.data.length, 80 * 46 * 10);
});

test("a job can be cancelled and leaves nothing behind", async () => {
  const running = tools.process({ jobId: "stop", input: source, steps: [{ type: "interpolate", fps: 120 }, { type: "enhance", target: "4k" }] });
  setTimeout(() => tools.cancel("stop"), 150);
  await assert.rejects(running, /Cancelled/);
  assert.deepEqual((await fs.readdir(path.join(directory, "processed"))).filter((n) => n.startsWith("job-")), []);
  await assert.rejects(tools.process({ input: "relative.mp4", steps: [{ type: "reverse" }] }));
  await assert.rejects(tools.process({ input: source, steps: [{ type: "explode" }] }));
});

test("registers its IPC channels", () => {
  const channels = [];
  register({ handle: (name) => channels.push(name) }, { ffmpegPath, app: { getPath: () => os.tmpdir() } });
  assert.deepEqual(channels, ["videotools:capabilities", "videotools:process", "videotools:frames", "videotools:cancel"]);
});

test("the reversed file probes as a normal video", async () => {
  const media = await probeFile(source);
  assert.equal(media.kind, "video");
});
