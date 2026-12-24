"use strict";
// Raw video frame I/O through ffmpeg pipes and the pixel maths shared by the
// vision tasks (tensor packing, matte upsampling).

const { spawn } = require("node:child_process");
const { ffmpegPath } = require("../../bins");

// Reads fixed-size raw frames from an ffmpeg process. Async-iterable; applies
// backpressure by pausing stdout while frames wait to be consumed.
class FrameReader {
  constructor(args, frameBytes, { bin = ffmpegPath } = {}) {
    this.frameBytes = frameBytes;
    this.queue = [];
    this.pending = [];
    this.pendingBytes = 0;
    this.ended = false;
    this.error = null;
    this.stderr = "";
    this.waiter = null;
    this.child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    this.child.stdout.on("data", (chunk) => this.onData(chunk));
    this.child.stderr.on("data", (d) => {
      this.stderr = (this.stderr + d.toString()).slice(-8192);
    });
    this.child.on("error", (e) => this.finish(e));
    this.child.on("close", (code) => this.finish(code === 0 || code === null ? null : new Error(`ffmpeg could not decode the video: ${this.stderr.trim().split("\n").slice(-2).join(" ")}`)));
  }

  onData(chunk) {
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    while (this.pendingBytes >= this.frameBytes) {
      const all = Buffer.concat(this.pending);
      const frame = Buffer.from(all.subarray(0, this.frameBytes));
      const rest = all.subarray(this.frameBytes);
      this.pending = rest.length ? [rest] : [];
      this.pendingBytes = rest.length;
      this.queue.push(frame);
    }
    if (this.queue.length >= 4) this.child.stdout.pause();
    this.wake();
  }

  finish(error) {
    if (this.ended) return;
    this.ended = true;
    if (error && !this.error) this.error = error;
    this.wake();
  }

  wake() {
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      w();
    }
  }

  async next() {
    for (;;) {
      if (this.queue.length) {
        const frame = this.queue.shift();
        if (this.queue.length < 2) this.child.stdout.resume();
        return frame;
      }
      if (this.ended) {
        if (this.error) throw this.error;
        return null;
      }
      await new Promise((r) => (this.waiter = r));
    }
  }

  kill() {
    if (!this.ended) this.child.kill("SIGKILL");
  }
}

// Writes frames to an ffmpeg encoder's stdin; resolves when ffmpeg exits.
class FrameWriter {
  constructor(args, { bin = ffmpegPath } = {}) {
    this.stderr = "";
    this.child = spawn(bin, args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    this.child.stderr.on("data", (d) => {
      this.stderr = (this.stderr + d.toString()).slice(-8192);
    });
    this.child.stdin.on("error", () => {});
    this.done = new Promise((resolve, reject) => {
      this.child.on("error", reject);
      this.child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg could not encode the result: ${this.stderr.trim().split("\n").slice(-2).join(" ")}`))));
    });
    this.done.catch(() => {});
  }

  async write(buffer) {
    if (!this.child.stdin.write(buffer)) await new Promise((r) => this.child.stdin.once("drain", r));
  }

  async end() {
    this.child.stdin.end();
    return this.done;
  }

  kill() {
    this.child.kill("SIGKILL");
  }
}

// Packed RGB (3 bytes/pixel) → normalised NCHW float32: (x / 255 - mean) / std.
function rgbToTensor(rgb, width, height, mean, std) {
  const plane = width * height;
  const out = new Float32Array(3 * plane);
  for (let c = 0; c < 3; c += 1) {
    const m = mean[c];
    const s = 1 / std[c];
    const o = c * plane;
    for (let i = 0; i < plane; i += 1) out[o + i] = (rgb[i * 3 + c] / 255 - m) * s;
  }
  return out;
}

// Bilinear lookup tables for resampling n source samples to m targets.
function resampleTable(n, m) {
  const i0 = new Int32Array(m);
  const i1 = new Int32Array(m);
  const f = new Float32Array(m);
  const scale = n / m;
  for (let j = 0; j < m; j += 1) {
    const x = Math.min(n - 1, Math.max(0, (j + 0.5) * scale - 0.5));
    i0[j] = Math.floor(x);
    i1[j] = Math.min(n - 1, i0[j] + 1);
    f[j] = x - i0[j];
  }
  return { i0, i1, f };
}

// Upsamples a 0..1 matte (mw × mh) into the alpha channel of an RGBA frame.
function writeAlpha(matte, mw, mh, rgba, width, height, tables) {
  const xs = tables ? tables.xs : resampleTable(mw, width);
  const ys = tables ? tables.ys : resampleTable(mh, height);
  for (let y = 0; y < height; y += 1) {
    const r0 = ys.i0[y] * mw;
    const r1 = ys.i1[y] * mw;
    const fy = ys.f[y];
    let p = y * width * 4 + 3;
    for (let x = 0; x < width; x += 1, p += 4) {
      const a0 = xs.i0[x];
      const a1 = xs.i1[x];
      const fx = xs.f[x];
      const top = matte[r0 + a0] + (matte[r0 + a1] - matte[r0 + a0]) * fx;
      const bottom = matte[r1 + a0] + (matte[r1 + a1] - matte[r1 + a0]) * fx;
      const a = top + (bottom - top) * fy;
      rgba[p] = a <= 0 ? 0 : a >= 1 ? 255 : Math.round(a * 255);
    }
  }
}

// Model input size: short side `short`, both sides multiples of `multiple`.
function modelSize(width, height, short = 352, multiple = 32) {
  const s = short / Math.min(width, height);
  const round = (v) => Math.max(multiple, Math.round((v * s) / multiple) * multiple);
  return { width: round(width), height: round(height) };
}

module.exports = { FrameReader, FrameWriter, rgbToTensor, resampleTable, writeAlpha, modelSize };
