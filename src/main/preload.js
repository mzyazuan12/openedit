"use strict";
// Exposes window.openedit (see docs/ARCHITECTURE.md, "IPC contract").
// Preloads run sandboxed, so this file may only require("electron").

const { contextBridge, ipcRenderer, webUtils } = require("electron");

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

// Events the renderer may subscribe to.
const EVENT_RE = /^(app:flush|menu:[a-z0-9-]+|export:progress|media:progress|ai:progress|videotools:progress)$/;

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
    pathOf: (file) => webUtils.getPathForFile(file), // a file dropped from Finder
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
  // Projects, folders and Trash on the home screen (src/main/features/home.js).
  home: {
    list: () => invoke("home:list"),
    createFolder: (name, parentId) => invoke("home:create-folder", name, parentId),
    renameFolder: (id, name) => invoke("home:rename-folder", id, name),
    deleteFolder: (id) => invoke("home:delete-folder", id),
    move: (items, folderId) => invoke("home:move", items, folderId),
    rename: (id, name) => invoke("home:rename", id, name),
    duplicate: (ids) => invoke("home:duplicate", ids),
    trash: (ids) => invoke("home:trash", ids),
    trashList: () => invoke("home:trash-list"),
    restore: (ids) => invoke("home:restore", ids),
    deleteForever: (ids) => invoke("home:delete-forever", ids),
    emptyTrash: () => invoke("home:empty-trash"),
    importProjects: (folderId) => invoke("home:import-projects", folderId),
    capcutList: () => invoke("home:capcut-list"),
    capcutChoose: () => invoke("home:capcut-choose"),
    capcutImport: (dir, options) => invoke("home:capcut-import", dir, options),
  },
  settings: {
    get: () => invoke("settings:get"),
    set: (patch) => invoke("settings:set", patch),
    chooseFolder: (current) => invoke("settings:choose-folder", current),
    paths: () => invoke("settings:paths"),
    cacheInfo: () => invoke("settings:cache-info"),
    clearCache: (kind) => invoke("settings:cache-clear", kind),
    makeProxy: (path) => invoke("settings:make-proxy", path),
  },
  captions: {
    save: (options) => invoke("captions:save", options || {}),
  },
  audio: {
    extract: (options) => invoke("audio:extract", options),
    save: (options) => invoke("audio:save", options),
  },
  videoTools: {
    capabilities: () => invoke("videotools:capabilities"),
    process: (options) => invoke("videotools:process", options),
    frames: (options) => invoke("videotools:frames", options),
    cancel: (id) => invoke("videotools:cancel", id),
    onProgress: (callback) => on("videotools:progress", callback),
  },
  // Decoders and files used by the export window.
  library: {
    video: {
      begin: (o) => invoke("library:video-begin", o),
      frame: (id, rgba) => invoke("library:video-frame", id, rgba),
      finish: (id) => invoke("library:video-finish", id),
      cancel: (id) => invoke("library:video-cancel", id),
    },
    templates: {
      list: () => invoke("library:templates-list"),
      save: (template) => invoke("library:template-save", template),
      rename: (id, name) => invoke("library:template-rename", id, name),
      delete: (id) => invoke("library:template-delete", id),
    },
    pathForFile: (file) => webUtils.getPathForFile(file),
  },
  xport: {
    decodeOpen: (options) => invoke("xport:decode-open", options),
    decodeFrame: (id, index) => invoke("xport:decode-frame", id, index),
    decodeClose: (id) => invoke("xport:decode-close", id),
    chooseFolder: (options) => invoke("xport:choose-folder", options || {}),
    folderInfo: (folder) => invoke("xport:folder-info", folder),
    writeText: (path, text) => invoke("xport:write-text", path, text),
    writeImage: (path, bytes) => invoke("xport:write-image", path, bytes),
  },
  app: {
    paths: () => invoke("app:paths"),
    flushed: () => ipcRenderer.send("app:flushed"),
    reveal: (path) => invoke("app:reveal", path),
    platform: process.platform,
  },
  on,
};

contextBridge.exposeInMainWorld("openedit", api);
