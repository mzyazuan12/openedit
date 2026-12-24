"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { run, ffmpegPath } = require("../src/main/bins");
const { createAudioFiles, register } = require("../src/main/features/audio");

test("extracts a video's sound to WAV and saves generated audio", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "oe-audio-"));
  try {
    const video = path.join(directory, "in.mp4");
    await run(ffmpegPath, ["-v", "error", "-f", "lavfi", "-i", "testsrc=s=64x36:r=10:d=2", "-f", "lavfi", "-i", "sine=f=440:d=2", "-shortest", "-c:v", "mpeg4", "-c:a", "aac", video]);
    const files = createAudioFiles({ ffmpegPath, directory: path.join(directory, "out") });
    const whole = await files.extract({ path: video });
    assert.match(whole.path, /\.wav$/);
    assert.ok(Math.abs(whole.duration - 2e6) < 100_000, `duration ${whole.duration}`);
    const part = await files.extract({ path: video, start: 500_000, duration: 1_000_000 });
    assert.ok(Math.abs(part.duration - 1e6) < 50_000);
    assert.notEqual(part.path, whole.path);
    assert.equal((await files.extract({ path: video })).path, whole.path);
    await assert.rejects(files.extract({ path: "relative.mp4" }));

    const saved = await files.save({ bytes: new Uint8Array([1, 2, 3]), name: "../music bed", ext: "exe" });
    assert.equal(path.dirname(saved.path), path.join(directory, "out"));
    assert.match(path.basename(saved.path), /^-?music-bed-[0-9a-f]+\.wav$|^---music-bed-[0-9a-f]+\.wav$/);
    await assert.rejects(files.save({ bytes: new Uint8Array(0) }));
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("registers its IPC channels", () => {
  const channels = [];
  register({ handle: (name) => channels.push(name) }, { ffmpegPath, app: { getPath: () => os.tmpdir() } });
  assert.deepEqual(channels, ["audio:extract", "audio:save"]);
});
