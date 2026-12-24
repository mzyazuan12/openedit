"use strict";
// Bundled FFmpeg/FFprobe paths and small process helpers.
// No Electron imports here so everything is testable with plain node.

const { spawn } = require("node:child_process");

// In a packaged app the binaries are unpacked next to app.asar.
function unpacked(p) {
  return p ? p.replace(/app\.asar([\\/])/, "app.asar.unpacked$1") : p;
}

const ffmpegPath = unpacked(process.env.OPENEDIT_FFMPEG || require("ffmpeg-static"));
const ffprobePath = unpacked(process.env.OPENEDIT_FFPROBE || require("ffprobe-static").path);

// Runs a process to completion. Resolves { code, stdout (Buffer), stderr (string) };
// rejects with an Error carrying the stderr tail when the exit code is non-zero.
function run(bin, args, { input, onStdout, signal, maxStderr = 64 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const out = [];
    let err = "";
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = () => {
      child.kill("SIGKILL");
      const e = new Error("Cancelled");
      e.cancelled = true;
      finish(reject, e);
    };
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener("abort", onAbort);
    }
    child.stdout.on("data", (chunk) => (onStdout ? onStdout(chunk) : out.push(chunk)));
    child.stderr.on("data", (chunk) => {
      err += chunk.toString();
      if (err.length > maxStderr) err = err.slice(-maxStderr);
    });
    child.on("error", (e) => finish(reject, e));
    child.on("close", (code) => {
      if (code === 0) finish(resolve, { code, stdout: Buffer.concat(out), stderr: err });
      else finish(reject, processError(bin, code, err));
    });
    child.stdin.on("error", () => {});
    if (input != null) child.stdin.end(input);
    else child.stdin.end();
  });
}

function processError(bin, code, stderr) {
  const name = require("node:path").basename(bin);
  const tail = String(stderr || "").trim().split("\n").slice(-4).join("\n");
  const e = new Error(`${name} exited with code ${code}${tail ? `: ${tail}` : ""}`);
  e.code = code;
  e.stderr = stderr;
  return e;
}

let encoderList = null;
async function encoders() {
  if (!encoderList) {
    encoderList = run(ffmpegPath, ["-hide_banner", "-encoders"])
      .then(({ stdout }) => {
        const set = new Set();
        for (const line of stdout.toString().split("\n")) {
          const m = /^\s*[VAS][A-Z.]{5}\s+(\S+)/.exec(line);
          if (m) set.add(m[1]);
        }
        return set;
      })
      .catch(() => new Set());
  }
  return encoderList;
}

// Concurrency limiter: limit(n) returns schedule(fn) → promise of fn().
function limit(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active += 1;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        active -= 1;
        next();
      });
  };
  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
}

// De-duplicates concurrent calls with the same key.
function dedupe() {
  const inflight = new Map();
  return (key, fn) => {
    if (inflight.has(key)) return inflight.get(key);
    const p = Promise.resolve()
      .then(fn)
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
}

module.exports = { ffmpegPath, ffprobePath, run, encoders, limit, dedupe, unpacked, processError };
