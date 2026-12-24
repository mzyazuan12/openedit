// Preferences store. Saved by the main process to a JSON file
// (window.openedit.settings); in a plain browser, or before that bridge exists,
// they are kept in localStorage.

import { create } from "zustand";
import { bridge } from "../bridge.js";
import { DEFAULT_SETTINGS, normalizeSettings } from "./defaults.js";

const LOCAL_KEY = "oe.settings";

function readLocal() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}");
  } catch {
    return {};
  }
}

export const useSettings = create((set, get) => ({
  values: normalizeSettings(typeof localStorage === "undefined" ? null : readLocal()),
  loaded: false,

  async load() {
    try {
      const stored = bridge.settings ? await bridge.settings.get() : readLocal();
      set({ values: normalizeSettings(stored), loaded: true });
    } catch (error) {
      console.warn("settings", error);
      set({ loaded: true });
    }
    return get().values;
  },

  async save(patch) {
    const values = normalizeSettings({ ...get().values, ...patch });
    set({ values });
    // localStorage mirrors the file so the first paint already has them.
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(values));
    } catch {}
    if (bridge.settings) await bridge.settings.set(values);
    return values;
  },
}));

export function getSettings() {
  return useSettings.getState().values;
}

export { DEFAULT_SETTINGS };
