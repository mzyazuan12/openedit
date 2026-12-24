"use strict";
// Worker process entry: runs one inference job at a time (see pool.js).
// Handlers are loaded lazily so a lane only loads the libraries it needs.

const config = JSON.parse(process.argv[2] || "{}");
const post = (message) => process.connected && process.send(message);
process.on("disconnect", () => process.exit()); // the app is gone

const HANDLERS = {
  "tts-kokoro": () => require("./tasks/kokoro"),
  "asr-onnx": () => require("./tasks/asr-onnx"),
  matte: () => require("./tasks/matte"),
  detect: () => require("./tasks/detect"),
  denoise: () => require("./tasks/denoise"),
  separate: () => require("./tasks/separate"),
  beats: () => require("./tasks/beats"),
};

process.on("message", async ({ id, type, payload }) => {
  const progress = (p) => post({ id, progress: p });
  try {
    const load = HANDLERS[type];
    if (!load) throw new Error(`Unknown AI task: ${type}`);
    const result = await load()(payload, { progress, config });
    post({ id, result });
  } catch (e) {
    post({ id, error: { message: (e && e.message) || String(e), stack: e && e.stack } });
  }
});
