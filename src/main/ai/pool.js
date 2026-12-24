"use strict";
// Persistent worker threads for model inference. Each named lane (speech,
// vision, audio) is one worker that keeps its models loaded between jobs and
// runs one job at a time; lanes run in parallel. An idle lane is terminated
// to give its memory back and restarted on the next job.

const path = require("node:path");
const { Worker } = require("node:worker_threads");

const WORKER_FILE = path.join(__dirname, "worker.js");

function createLane(name, { workerData, idleMs = 180_000, file = WORKER_FILE } = {}) {
  let worker = null;
  let current = null; // { id, resolve, reject, onProgress }
  let idleTimer = null;
  let nextId = 1;
  const queue = [];

  function stopIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
  }

  function armIdleTimer() {
    stopIdleTimer();
    if (idleMs > 0) {
      idleTimer = setTimeout(() => terminate(), idleMs);
      if (idleTimer.unref) idleTimer.unref();
    }
  }

  function failCurrent(error) {
    if (!current) return;
    const job = current;
    current = null;
    job.reject(error);
  }

  function spawn() {
    const w = new Worker(file, { workerData: { ...workerData, lane: name } });
    w.on("message", (msg) => {
      if (!current || msg.id !== current.id) return;
      if (msg.progress) {
        try {
          current.onProgress && current.onProgress(msg.progress);
        } catch {}
        return;
      }
      const job = current;
      current = null;
      if (msg.error) {
        const e = new Error(msg.error.message);
        if (msg.error.stack) e.workerStack = msg.error.stack;
        job.reject(e);
      } else job.resolve(msg.result);
      pump();
    });
    w.on("error", (e) => {
      if (worker === w) worker = null;
      failCurrent(e);
      pump();
    });
    w.on("exit", (code) => {
      if (worker === w) worker = null;
      if (current) failCurrent(new Error(`The ${name} worker stopped unexpectedly (code ${code})`));
      pump();
    });
    return w;
  }

  // A busy worker keeps the process alive; an idle one does not.
  function pump() {
    if (current || !queue.length) {
      if (!current && !queue.length) {
        if (worker) worker.unref();
        armIdleTimer();
      }
      return;
    }
    stopIdleTimer();
    if (!worker) worker = spawn();
    worker.ref();
    current = queue.shift();
    worker.postMessage({ id: current.id, type: current.type, payload: current.payload });
  }

  function run(type, payload, onProgress) {
    return new Promise((resolve, reject) => {
      queue.push({ id: nextId++, type, payload, resolve, reject, onProgress });
      pump();
    });
  }

  async function terminate() {
    stopIdleTimer();
    const w = worker;
    worker = null;
    if (w) await w.terminate().catch(() => {});
  }

  return {
    run,
    terminate,
    get busy() {
      return Boolean(current) || queue.length > 0;
    },
  };
}

function createPool({ workerData, idle = {} } = {}) {
  const lanes = new Map();
  function lane(name) {
    if (!lanes.has(name)) lanes.set(name, createLane(name, { workerData, idleMs: idle[name] ?? 180_000 }));
    return lanes.get(name);
  }
  return {
    run: (laneName, type, payload, onProgress) => lane(laneName).run(type, payload, onProgress),
    async terminate() {
      await Promise.all([...lanes.values()].map((l) => l.terminate()));
    },
  };
}

module.exports = { createPool, createLane };
