// Preferences that act on their own while the app runs: the export-complete
// sound and notification, preview proxies, and saving before the window closes.
// Imported once (by Home.jsx); does nothing inside the hidden export window.

import { bridge, mediaUrl } from "../bridge.js";
import { useEditor } from "../store.js";
import { useSettings, getSettings } from "./settingsStore.js";

const proxies = new Map();   // source path → proxy path
const asked = new Set();
let installed = false;

// URL the preview player should load for a material. Export keeps using
// mediaUrl(), so renders always come from the original files.
export function previewUrl(material) {
  if (getSettings().proxyEnabled && material?.path && proxies.has(material.path)) return bridge.media.fileUrl(proxies.get(material.path));
  return mediaUrl(material);
}

// Makes 720p preview copies of large videos in the open project.
export function requestProxies(project) {
  if (!getSettings().proxyEnabled || !bridge.settings?.makeProxy || !project) return;
  for (const m of Object.values(project.materials || {})) {
    if (m.kind !== "video" || m.missing || !m.path || m.url || asked.has(m.path)) continue;
    if (Math.min(m.width || 0, m.height || 0) <= 720) continue;
    asked.add(m.path);
    bridge.settings.makeProxy(m.path)
      .then((r) => r?.path && proxies.set(m.path, r.path))
      .catch((error) => console.warn("proxy", error));
  }
}

export function forgetProxies() {
  proxies.clear();
  asked.clear();
}

// Two soft rising notes, made here so no sound file is needed.
export function playDoneSound() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  [[660, 0], [990, 0.14]].forEach(([frequency, at]) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + at;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.5);
  });
  setTimeout(() => ctx.close(), 1000);
}

export function installSettingsEffects() {
  if (installed || typeof window === "undefined" || location.hash.startsWith("#/export")) return;
  installed = true;
  useSettings.getState().load().then(() => requestProxies(useEditor.getState().project));

  const finished = new Set();
  bridge.export?.onProgress?.((p) => {
    if (!p?.done || p.error || finished.has(p.jobId)) return;
    finished.add(p.jobId);
    const settings = getSettings();
    if (settings.exportSound) playDoneSound();
    if (settings.notifications && typeof Notification !== "undefined") {
      new Notification("Export complete", { body: p.path ? p.path.split("/").pop() : "", silent: settings.exportSound });
    }
  });

  useEditor.subscribe((state, previous) => {
    if (state.project !== previous.project && state.screen === "editor") requestProxies(state.project);
  });
  useSettings.subscribe((state, previous) => {
    if (state.values.proxyEnabled && !previous.values.proxyEnabled) requestProxies(useEditor.getState().project);
  });

  // A long auto save interval must not lose the last edits on quit.
  window.addEventListener("beforeunload", () => {
    const s = useEditor.getState();
    if (s.screen === "editor") s.saveNow();
  });
}
