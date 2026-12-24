"use strict";
// Loads preload.js with a fake electron module and checks the exposed API.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadPreload() {
  const calls = [];
  const listeners = new Map();
  let exposed = null;
  const electron = {
    contextBridge: { exposeInMainWorld: (name, api) => (exposed = { name, api }) },
    ipcRenderer: {
      invoke: (channel, ...args) => {
        calls.push([channel, ...args]);
        return Promise.resolve(channel);
      },
      on: (channel, fn) => listeners.set(channel, fn),
      removeListener: (channel, fn) => listeners.get(channel) === fn && listeners.delete(channel),
    },
  };
  const src = fs.readFileSync(path.join(__dirname, "../src/main/preload.js"), "utf8");
  const sandbox = { require: (name) => (name === "electron" ? electron : assert.fail(`preload required ${name}`)), process: { platform: "darwin" } };
  vm.runInNewContext(src, sandbox, { filename: "preload.js" });
  return { exposed, calls, listeners };
}

test("exposes window.openedit with the contract surface", () => {
  const { exposed } = loadPreload();
  assert.equal(exposed.name, "openedit");
  const api = exposed.api;
  assert.deepEqual(Object.keys(api.media).sort(), ["fileUrl", "import", "onProgress", "pathOf", "probe", "proxy", "thumbnails", "waveform"]);
  assert.deepEqual(Object.keys(api.project).sort(), ["delete", "duplicate", "list", "load", "rename", "save"]);
  assert.deepEqual(Object.keys(api.export).sort(), ["audio", "cancel", "choosePath", "fail", "finish", "frame", "job", "onProgress", "start"]);
  assert.deepEqual(Object.keys(api.ai).sort(), ["beats", "captions", "onProgress", "processAudio", "reframe", "removeBackground", "saveRecording", "tts", "voices"]);
  assert.equal(typeof api.app.paths, "function");
  assert.equal(api.app.platform, "darwin");
  assert.equal(typeof api.on, "function");
  assert.equal(api.media.fileUrl("/a b.mp4"), "oe-media://local/%2Fa%20b.mp4");
});

test("calls map to IPC channels with their arguments", async () => {
  const { exposed, calls } = loadPreload();
  const { media, project, export: exp, app } = exposed.api;
  await media.thumbnails("/a.mp4", { count: 5, height: 60 });
  await media.waveform("/a.mp4");
  await project.save({ id: "p" }, { coverDataUrl: "data:," });
  await project.rename("p", "N");
  const rgba = new Uint8Array(16);
  await exp.frame("j", rgba);
  const pcm = new Float32Array(4);
  await exp.audio("j", pcm, 48000, 2);
  await exp.finish("j");
  await app.paths();
  const plain = (v) => JSON.parse(JSON.stringify(v)); // objects created inside the vm context
  assert.deepEqual(calls[0], ["media:thumbnails", "/a.mp4", { count: 5, height: 60 }]);
  assert.deepEqual(plain(calls[1]), ["media:waveform", "/a.mp4", {}]);
  assert.deepEqual(calls[2], ["project:save", { id: "p" }, { coverDataUrl: "data:," }]);
  assert.deepEqual(calls[3], ["project:rename", "p", "N"]);
  assert.equal(calls[4][0], "export:frame");
  assert.equal(calls[4][2], rgba);
  assert.deepEqual(calls[5].slice(0, 2), ["export:audio", "j"]);
  assert.deepEqual(calls[5].slice(3), [48000, 2]);
  assert.deepEqual(calls[6], ["export:finish", "j"]);
  assert.deepEqual(calls[7], ["app:paths"]);
});

test("on() only allows known event channels and returns an unsubscribe", () => {
  const { exposed, listeners } = loadPreload();
  const got = [];
  const off = exposed.api.on("menu:import", (payload) => got.push(payload));
  listeners.get("menu:import")({ sender: null }, { x: 1 });
  assert.deepEqual(got, [{ x: 1 }]);
  off();
  assert.equal(listeners.has("menu:import"), false);
  exposed.api.export.onProgress(() => {});
  assert.ok(listeners.has("export:progress"));
  const offAi = exposed.api.ai.onProgress(() => {});
  assert.ok(listeners.has("ai:progress"));
  offAi();
  assert.equal(listeners.has("ai:progress"), false);
  assert.throws(() => exposed.api.on("ipc-internal", () => {}), /Unknown event channel/);
});

test("ai calls map to IPC channels", async () => {
  const { exposed, calls } = loadPreload();
  const { ai } = exposed.api;
  const plain = (v) => JSON.parse(JSON.stringify(v));
  await ai.voices();
  await ai.tts({ text: "Hi", voice: "kokoro:af_heart", speed: 1 });
  await ai.captions({ segments: [], language: null });
  await ai.removeBackground({ path: "/a.mp4", kind: "video", start: 0, duration: 1 });
  await ai.processAudio({ task: "denoise", path: "/a.wav", start: 0, duration: 1 });
  await ai.beats({ path: "/a.wav" });
  await ai.reframe({ path: "/a.mp4", start: 0, duration: 1, canvas: { width: 1080, height: 1920 }, width: 1920, height: 1080 });
  const bytes = new Uint8Array(4);
  await ai.saveRecording(bytes);
  assert.deepEqual(calls.map((c) => c[0]), ["ai:voices", "ai:tts", "ai:captions", "ai:remove-background", "ai:process-audio", "ai:beats", "ai:reframe", "ai:save-recording"]);
  assert.deepEqual(plain(calls[1][1]), { text: "Hi", voice: "kokoro:af_heart", speed: 1 });
  assert.equal(calls[7][1], bytes);
});
