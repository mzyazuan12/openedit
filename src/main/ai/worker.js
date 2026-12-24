"use strict";
// Worker thread entry: runs one inference job at a time (see pool.js).
// Handlers are loaded lazily so a lane only loads the libraries it needs.

const { parentPort, workerData } = require("node:worker_threads");

const HANDLERS = {
  "tts-kokoro": () => require("./tasks/kokoro"),
  "asr-onnx": () => require("./tasks/asr-onnx"),
  matte: () => require("./tasks/matte"),
  detect: () => require("./tasks/detect"),
  separate: () => require("./tasks/separate"),
  beats: () => require("./tasks/beats"),
};

parentPort.on("message", async ({ id, type, payload }) => {
  const progress = (p) => parentPort.postMessage({ id, progress: p });
  try {
    const load = HANDLERS[type];
    if (!load) throw new Error(`Unknown AI task: ${type}`);
    const result = await load()(payload, { progress, config: workerData });
    parentPort.postMessage({ id, result });
  } catch (e) {
    parentPort.postMessage({ id, error: { message: (e && e.message) || String(e), stack: e && e.stack } });
  }
});
