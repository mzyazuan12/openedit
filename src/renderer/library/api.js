// window.openedit.library (src/main/features/library.js). Without it (plain
// browser) templates are kept in localStorage and video assets are unavailable.

const native = () => (typeof window !== "undefined" ? window.openedit?.library : null);

export const libraryIpc = () => {
  const api = native();
  if (!api) throw new Error("This needs the desktop app.");
  return api;
};

export const pathForFile = (file) => native()?.pathForFile?.(file) || "";

const KEY = "openedit.templates";
const listeners = new Set();
const changed = () => { for (const listener of listeners) listener(); };
const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
};
const write = (list) => localStorage.setItem(KEY, JSON.stringify(list));

export const templateStore = {
  list: async () => (native() ? native().templates.list() : read()),
  async save(template) {
    if (native()) await native().templates.save(template);
    else write([template, ...read().filter((t) => t.id !== template.id)]);
    changed();
  },
  async rename(id, name) {
    if (native()) await native().templates.rename(id, name);
    else write(read().map((t) => (t.id === id ? { ...t, name } : t)));
    changed();
  },
  async delete(id) {
    if (native()) await native().templates.delete(id);
    else write(read().filter((t) => t.id !== id));
    changed();
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
