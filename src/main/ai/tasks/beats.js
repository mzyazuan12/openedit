"use strict";
// Beat detection (worker side): decodes mono 22.05 kHz audio and runs the
// tracker in ../beats.js.

const { decodeAudioArgs } = require("../ffargs");
const { spawnProcess, f32 } = require("../util");
const { ffmpegPath } = require("../../bins");
const { detectBeats, SR } = require("../beats");

module.exports = async function beats({ path: input, start = 0, duration = 0, level = 1 }, { progress }) {
  progress({ progress: 0.1, message: "Reading the audio…" });
  const { stdout } = await spawnProcess(ffmpegPath, decodeAudioArgs({ path: input, start, duration, sampleRate: SR, channels: 1 }));
  const samples = f32(stdout);
  progress({ progress: 0.4, message: "Finding beats…" });
  const result = detectBeats(samples, SR, { level });
  return { beats: result.beats.map((t) => Math.round(t * 1e6) + start), bpm: result.bpm };
};
