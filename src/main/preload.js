"use strict";
// Exposes window.openedit (see docs/ARCHITECTURE.md, "IPC contract").
// Preloads run sandboxed, so this file may only require("electron").

const { contextBridge, ipcRenderer } = require("electron");

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

// Events the renderer may subscribe to.
const EVENT_RE = /^(menu:[a-z0-9-]+|export:progress|media:progress|ai:progress)$/;

function on(channel, callback) {
  if (!EVENT_RE.test(channel)) throw new Error(`Unknown event channel: ${channel}`);
  if (typeof callback !== "function") throw new Error("on() needs a callback");
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// Keep in sync with fileUrl() in src/main/protocol.js.
function fileUrl(filePath) {
  return `oe-media://local/${encodeURIComponent(String(filePath))}`;
}

const api = {
  media: {
    import: () => invoke("media:import"),
    probe: (path) => invoke("media:probe", path),
    thumbnails: (path, options) => invoke("media:thumbnails", path, options || {}),
    waveform: (path, options) => invoke("media:waveform", path, options || {}),
    proxy: (path) => invoke("media:proxy", path),
    fileUrl,
    onProgress: (callback) => on("media:progress", callback),
  },
  project: {
    list: () => invoke("project:list"),
    load: (id) => invoke("project:load", id),
    save: (project, options) => invoke("project:save", project, options || {}),
    delete: (id) => invoke("project:delete", id),
    duplicate: (id) => invoke("project:duplicate", id),
    rename: (id, name) => invoke("project:rename", id, name),
  },
  export: {
    start: (options) => invoke("export:start", options),
    job: (jobId) => invoke("export:job", jobId),
    frame: (jobId, rgba) => invoke("export:frame", jobId, rgba),
    audio: (jobId, pcm, sampleRate, channels) => invoke("export:audio", jobId, pcm, sampleRate, channels),
    finish: (jobId) => invoke("export:finish", jobId),
    cancel: (jobId) => invoke("export:cancel", jobId),
    fail: (jobId, message) => invoke("export:fail", jobId, message),
    choosePath: (options) => invoke("export:choose-path", options || {}),
    onProgress: (callback) => on("export:progress", callback),
  },
  // Local AI tools (src/main/ai). Times are integer microseconds.
  ai: {
    voices: () => invoke("ai:voices"),
    tts: (options) => invoke("ai:tts", options || {}),
    captions: (options) => invoke("ai:captions", options || {}),
    removeBackground: (options) => invoke("ai:remove-background", options || {}),
    processAudio: (options) => invoke("ai:process-audio", options || {}),
    beats: (options) => invoke("ai:beats", options || {}),
    reframe: (options) => invoke("ai:reframe", options || {}),
    saveRecording: (bytes) => invoke("ai:save-recording", bytes),
    onProgress: (callback) => on("ai:progress", callback),
  },
  app: {
    paths: () => invoke("app:paths"),
    reveal: (path) => invoke("app:reveal", path),
    platform: process.platform,
  },
  on,
};

contextBridge.exposeInMainWorld("openedit", api);
