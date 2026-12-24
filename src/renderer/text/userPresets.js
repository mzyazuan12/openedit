// "Save as preset": the current look, kept on this Mac.

import { useSyncExternalStore } from "react";

const KEY = "oe.textPresets";
const LIMIT = 200;
const listeners = new Set();
let cache = null;

const read = () => {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    cache = [];
  }
  return cache;
};

const write = (list) => {
  cache = list;
  localStorage.setItem(KEY, JSON.stringify(list));
  for (const listener of listeners) listener();
};

export function savePreset(style, text = "Default text") {
  const list = read();
  if (list.length >= LIMIT) return null;
  const preset = { id: `user-${Date.now().toString(36)}`, name: `Preset ${list.length + 1}`, style: structuredClone(style), text };
  write([...list, preset]);
  return preset;
}

export const deletePreset = (id) => write(read().filter((p) => p.id !== id));

export function useUserPresets() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, read);
}
