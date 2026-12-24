"use strict";
// @huggingface/transformers setup for worker threads: models are cached in
// <userData>/models/hf/<model id>/..., and download progress is reported as
// one 0..1 value across all files of a model.

const fs = require("node:fs");
const path = require("node:path");

let configured = false;

function transformers(config) {
  const t = require("@huggingface/transformers");
  if (!configured) {
    configured = true;
    t.env.cacheDir = config.hfDir;
    t.env.allowLocalModels = false;
    t.env.allowRemoteModels = true;
    t.env.useBrowserCache = false;
    t.env.useFSCache = true;
  }
  return t;
}

function modelDir(config, id) {
  return path.join(config.hfDir, ...id.split("/"));
}

// True when a model's files are already in the cache (no download needed).
function isCached(config, id) {
  const dir = modelDir(config, id);
  try {
    return fs.existsSync(path.join(dir, "config.json")) && fs.readdirSync(path.join(dir, "onnx")).some((f) => f.endsWith(".onnx"));
  } catch {
    return false;
  }
}

// Returns a transformers progress_callback that reports the download as one
// value, or a single "Loading" message when the model is already cached.
function downloadProgress(config, id, label, progress) {
  if (isCached(config, id)) {
    progress({ progress: null, message: `Loading ${label}…` });
    return undefined;
  }
  const files = new Map();
  let last = 0;
  return (p) => {
    if (!p || !p.file) return;
    if (p.status === "progress") {
      files.set(p.file, { loaded: Number(p.loaded) || 0, total: Number(p.total) || 0 });
    } else if (p.status === "done") {
      const f = files.get(p.file);
      if (f && f.total) f.loaded = f.total;
    } else return;
    const now = Date.now();
    if (now - last < 150 && p.status !== "done") return;
    last = now;
    let loaded = 0;
    let total = 0;
    for (const f of files.values()) {
      loaded += f.loaded;
      total += f.total;
    }
    if (!total) return;
    progress({ progress: Math.min(1, loaded / total), message: `Downloading ${label} (${Math.round(loaded / 1e6)} of ${Math.round(total / 1e6)} MB)`, download: true });
  };
}

// Loads with one retry after clearing the model's cache (a download that was
// cut off leaves a truncated file behind).
async function loadWithRetry(config, id, load) {
  try {
    return await load();
  } catch (e) {
    if (/fetch|network|ENOTFOUND|ECONN|EAI_AGAIN/i.test(e.message)) throw new Error(`Could not download the model (${e.message}). Check the internet connection and try again.`);
    fs.rmSync(modelDir(config, id), { recursive: true, force: true });
    return load();
  }
}

module.exports = { transformers, downloadProgress, isCached, modelDir, loadWithRetry };
