"use strict";
// Noise reduction (worker side): decode the range, clean it, write a WAV.

const fs = require("node:fs");
const path = require("node:path");
const { decodeAudioArgs, denoiseAmount } = require("../ffargs");
const { spawnProcess, encodeWav, f32 } = require("../util");
const { ffmpegPath } = require("../../bins");
const { denoise } = require("../spectral");

const SR = 48000;

module.exports = async function run({ path: input, start = 0, duration = 0, channels = 2, strength, output }, { progress }) {
  const { stdout } = await spawnProcess(ffmpegPath, decodeAudioArgs({ path: input, start, duration, sampleRate: SR, channels }));
  const clean = denoise(f32(stdout), channels, denoiseAmount(strength), (p) => progress({ progress: p, message: "Reducing noise…" }));
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const tmp = `${output}.tmp`;
  fs.writeFileSync(tmp, encodeWav(clean, SR, channels));
  fs.renameSync(tmp, output);
  return { path: output };
};
