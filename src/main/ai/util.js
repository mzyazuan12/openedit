"use strict";
// Small shared helpers for the AI services: time units, temp dirs, process
// spawning with streamed stderr, WAV encoding. No Electron imports.

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { processError } = require("../bins");

const US = 1_000_000;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const toSec = (us) => Number(us || 0) / US;
const toUs = (sec) => Math.round(Number(sec || 0) * US);

function finiteOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Seconds as a short decimal string for ffmpeg (-ss/-t).
function secArg(sec) {
  return Math.max(0, sec).toFixed(6).replace(/\.?0+$/, "") || "0";
}

function hash(...parts) {
  return crypto.createHash("sha1").update(parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join("|")).digest("hex").slice(0, 16);
}

async function makeTempDir(prefix = "openedit-ai-") {
  return fsp.mkdtemp(path.join(os.tmpdir(), prefix));
}

// Runs fn(dir) with a fresh temp directory that is always removed afterwards.
async function withTempDir(fn, prefix) {
  const dir = await makeTempDir(prefix);
  try {
    return await fn(dir);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// Spawns a process and streams its output. Resolves { stdout (Buffer unless
// onStdout is given), stderr (tail) }; rejects with the stderr tail on failure.
// onStderrLine receives complete stderr lines (handy for progress parsing).
function spawnProcess(bin, args, { onStdout, onStderrLine, stdin, signal, env, maxStderr = 64 * 1024 } = {}) {
  let child;
  const promise = new Promise((resolve, reject) => {
    child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: env || process.env });
    const out = [];
    let err = "";
    let partial = "";
    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = () => {
      child.kill("SIGKILL");
      const e = new Error("Cancelled");
      e.cancelled = true;
      done(reject, e);
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort);
    }
    child.stdout.on("data", (chunk) => (onStdout ? onStdout(chunk) : out.push(chunk)));
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      err += text;
      if (err.length > maxStderr) err = err.slice(-maxStderr);
      if (onStderrLine) {
        partial += text;
        const lines = partial.split(/\r?\n|\r/);
        partial = lines.pop();
        for (const line of lines) if (line) onStderrLine(line);
      }
    });
    child.on("error", (e) => done(reject, e));
    child.on("close", (code) => {
      if (code === 0) done(resolve, { stdout: Buffer.concat(out), stderr: err });
      else done(reject, processError(bin, code, err));
    });
    child.stdin.on("error", () => {});
    if (stdin === "keep") return; // caller writes to child.stdin
    if (stdin != null) child.stdin.end(stdin);
    else child.stdin.end();
  });
  promise.child = child;
  return promise;
}

// 16-bit PCM WAV from mono or interleaved float samples (-1..1).
function encodeWav(samples, sampleRate, channels = 1) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    buf.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), 44 + i * 2);
  }
  return buf;
}

async function writeFileAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

// Little-endian float32 PCM bytes → Float32Array (copies when unaligned).
function f32(buffer) {
  if (buffer.byteOffset % 4 === 0) return new Float32Array(buffer.buffer, buffer.byteOffset, Math.floor(buffer.length / 4));
  const copy = Buffer.from(buffer);
  return new Float32Array(copy.buffer, copy.byteOffset, Math.floor(copy.length / 4));
}

module.exports = { US, clamp, toSec, toUs, finiteOr, secArg, hash, makeTempDir, withTempDir, spawnProcess, encodeWav, writeFileAtomic, exists, f32 };
