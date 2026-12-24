// "My presets" for colour adjustments and retouch, kept on this computer.

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
};
const listeners = new Set();
const save = (key, list) => {
  localStorage.setItem(key, JSON.stringify(list));
  for (const listener of listeners) listener();
};

export const ADJUST_PRESETS = "openedit.adjustPresets";
export const RETOUCH_PRESETS = "openedit.retouchPresets";

export const listPresets = (key) => read(key);
export const onPresets = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function addPreset(key, name, values) {
  const list = read(key);
  if (list.some((p) => p.name === name)) return false;
  save(key, [...list, { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, values }]);
  return true;
}

export const removePreset = (key, id) => save(key, read(key).filter((p) => p.id !== id));
