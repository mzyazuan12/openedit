// Where "My presets" are kept.

import { useSyncExternalStore } from "react";

const KEY = "openedit.myPresets";
const LIMIT = 200;
const listeners = new Set();
let cache = null;

function read() {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(list) {
  localStorage.setItem(KEY, JSON.stringify(list));
  cache = list;
  for (const listener of listeners) listener();
}

export function addMyPreset(kind, name, values) {
  if (read().length >= LIMIT) throw new Error(`There is room for ${LIMIT} presets. Delete one first.`);
  const preset = { id: `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind, name, values };
  write([...read(), preset]);
  return preset;
}

export const renameMyPreset = (id, name) => write(read().map((p) => (p.id === id ? { ...p, name } : p)));
export const removeMyPreset = (id) => write(read().filter((p) => p.id !== id));

export function useMyPresets() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, read);
}
