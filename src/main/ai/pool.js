"use strict";
// Persistent worker processes for model inference. Each named lane (speech,
// vision, audio) is one process that keeps its models loaded between jobs and
// runs one job at a time; lanes run in parallel. An idle lane is stopped to
// give its memory back and restarted on the next job. They are processes, not
// threads, so a model that runs out of memory cannot take the editor with it.

const path = require("node:path");
const { fork } = require("node:child_process");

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
    const w = fork(file, [JSON.stringify({ ...workerData, lane: name })], {
      // Electron's own binary then behaves as plain Node.
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      execArgv: [],
      serialization: "advanced",
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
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
    w.on("exit", (code, signal) => {
      // A replacement may already be running the current job.
      if (worker && worker !== w) return;
      worker = null;
      if (current) failCurrent(new Error(`The ${name} model stopped unexpectedly (${signal || `code ${code}`}). It may need more free memory.`));
      pump();
    });
    return w;
  }

  function hold(w, on) {
    const call = on ? "ref" : "unref";
    w[call]();
    w.channel?.[call]();
  }

  // A busy worker keeps the process alive; an idle one does not.
  function pump() {
    if (current || !queue.length) {
      if (!current && !queue.length) {
        if (worker) hold(worker, false);
        armIdleTimer();
      }
      return;
    }
    stopIdleTimer();
    if (!worker) worker = spawn();
    hold(worker, true);
    current = queue.shift();
    worker.send({ id: current.id, type: current.type, payload: current.payload });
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
    if (!w || w.exitCode !== null || w.signalCode !== null) return;
    w.ref();
    const gone = new Promise((resolve) => w.once("exit", resolve));
    w.kill("SIGKILL");
    failCurrent(new Error(`The ${name} model was stopped`));
    await gone;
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
