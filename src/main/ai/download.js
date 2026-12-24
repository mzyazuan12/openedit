"use strict";
// Model downloader: streams a file into <dir>/<file>.part with progress,
// resumes a partial download with a Range request, checks size and SHA-256,
// then renames into place. Concurrent requests for the same file share one
// download (every caller gets the progress).

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const UA = "Openedit (open-source video editor)";

function mb(bytes) {
  return `${Math.round(bytes / 1e6)} MB`;
}

async function sizeOf(p) {
  try {
    return (await fsp.stat(p)).size;
  } catch {
    return -1;
  }
}

async function sha256File(p) {
  const h = crypto.createHash("sha256");
  await new Promise((resolve, reject) => {
    fs.createReadStream(p).on("data", (d) => h.update(d)).on("end", resolve).on("error", reject);
  });
  return h.digest("hex");
}

function createDownloader({ dir, fetchImpl = globalThis.fetch } = {}) {
  if (!dir) throw new Error("createDownloader needs dir");
  const inflight = new Map(); // file → { promise, listeners:Set }

  function pathFor(spec) {
    return path.join(dir, spec.file);
  }

  async function isReady(spec) {
    const size = await sizeOf(pathFor(spec));
    return size > 0 && (!spec.size || size === spec.size);
  }

  async function fetchOnce(spec, emit) {
    const target = pathFor(spec);
    const part = `${target}.part`;
    await fsp.mkdir(path.dirname(target), { recursive: true });
    let have = Math.max(0, await sizeOf(part));
    if (spec.size && have > spec.size) {
      await fsp.rm(part, { force: true });
      have = 0;
    }
    const headers = { "User-Agent": UA };
    if (have > 0) headers.Range = `bytes=${have}-`;
    const res = await fetchImpl(spec.url, { headers, redirect: "follow" });
    if (res.status === 416 && spec.size && have === spec.size) {
      // Already complete.
    } else if (!res.ok) {
      throw new Error(`Download of ${spec.label || spec.file} failed: HTTP ${res.status}`);
    } else {
      const append = have > 0 && res.status === 206;
      if (!append) have = 0;
      const length = Number(res.headers.get("content-length")) || 0;
      const total = spec.size || (length ? have + length : 0);
      const out = fs.createWriteStream(part, { flags: append ? "a" : "w" });
      let loaded = have;
      let lastEmit = 0;
      try {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          loaded += value.length;
          if (!out.write(Buffer.from(value.buffer, value.byteOffset, value.length))) {
            await new Promise((r) => out.once("drain", r));
          }
          const now = Date.now();
          if (now - lastEmit > 150) {
            lastEmit = now;
            emit(loaded, total);
          }
        }
      } finally {
        await new Promise((resolve) => out.end(resolve));
      }
      emit(loaded, total);
    }
    const got = await sizeOf(part);
    if (spec.size && got !== spec.size) throw new Error(`Download of ${spec.label || spec.file} is incomplete (${mb(got)} of ${mb(spec.size)})`);
    if (spec.sha256) {
      const digest = await sha256File(part);
      if (digest !== spec.sha256) {
        await fsp.rm(part, { force: true });
        throw new Error(`Download of ${spec.label || spec.file} is damaged (checksum mismatch)`);
      }
    }
    await fsp.rename(part, target);
    return target;
  }

  // Ensures the model file exists. onProgress({ loaded, total, progress, message }).
  async function ensure(spec, onProgress) {
    const target = pathFor(spec);
    if (await isReady(spec)) return target;
    let entry = inflight.get(spec.file);
    if (!entry) {
      const listeners = new Set();
      const emit = (loaded, total) => {
        const progress = total ? Math.min(1, loaded / total) : null;
        const message = total ? `Downloading ${spec.label || "model"} (${mb(loaded)} of ${mb(total)})` : `Downloading ${spec.label || "model"} (${mb(loaded)})`;
        for (const fn of listeners) {
          try {
            fn({ loaded, total, progress, message });
          } catch {}
        }
      };
      const attempt = async () => {
        try {
          return await fetchOnce(spec, emit);
        } catch (e) {
          if (/damaged|HTTP 4/.test(e.message)) throw e;
          // One retry (resumes from the partial file) for dropped connections.
          return fetchOnce(spec, emit);
        }
      };
      entry = { listeners, promise: attempt().finally(() => inflight.delete(spec.file)) };
      inflight.set(spec.file, entry);
    }
    if (onProgress) entry.listeners.add(onProgress);
    try {
      return await entry.promise;
    } finally {
      if (onProgress) entry.listeners.delete(onProgress);
    }
  }

  return { ensure, isReady, pathFor, dir };
}

module.exports = { createDownloader, sha256File };
