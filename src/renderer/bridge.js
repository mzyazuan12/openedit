// Access to the main process. In Electron this is `window.openedit` from the
// preload script. In a plain browser (UI development) a small fallback keeps
// the editor usable: files come from a file picker as blob URLs and projects
// live in localStorage.

const native = typeof window !== "undefined" ? window.openedit : null;

function pickFiles(accept) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = accept;
    input.onchange = () => resolve([...input.files]);
    input.click();
  });
}

function probeBlob(file) {
  const url = URL.createObjectURL(file);
  const kind = file.type.startsWith("video") ? "video" : file.type.startsWith("audio") ? "audio" : "image";
  return new Promise((resolve) => {
    const base = { path: url, url, kind, name: file.name, size: file.size };
    if (kind === "image") {
      const image = new Image();
      image.onload = () => resolve({ ...base, width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => resolve(base);
      image.src = url;
      return;
    }
    const element = document.createElement(kind);
    element.preload = "metadata";
    element.onloadedmetadata = () =>
      resolve({ ...base, duration: Math.round(element.duration * 1e6), width: element.videoWidth || 0, height: element.videoHeight || 0, hasAudio: true, fps: 30 });
    element.onerror = () => resolve(base);
    element.src = url;
  });
}

const web = {
  isNative: false,
  media: {
    async import() {
      const files = await pickFiles("video/*,audio/*,image/*");
      return Promise.all(files.map(probeBlob));
    },
    fileUrl: (path) => path,
    async thumbnails() { return []; },
    async waveform() { return null; },
    async proxy(path) { return { path }; },
  },
  project: {
    async list() {
      return Object.values(JSON.parse(localStorage.getItem("oe.projects") || "{}"))
        .map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, ratio: p.canvas.ratio, duration: 0, cover: localStorage.getItem(`oe.cover.${p.id}`) }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async load(id) { return JSON.parse(localStorage.getItem("oe.projects") || "{}")[id]; },
    async save(project, { coverDataUrl } = {}) {
      const all = JSON.parse(localStorage.getItem("oe.projects") || "{}");
      all[project.id] = project;
      localStorage.setItem("oe.projects", JSON.stringify(all));
      if (coverDataUrl) try { localStorage.setItem(`oe.cover.${project.id}`, coverDataUrl); } catch {}
      return { ok: true };
    },
    async delete(id) {
      const all = JSON.parse(localStorage.getItem("oe.projects") || "{}");
      delete all[id];
      localStorage.setItem("oe.projects", JSON.stringify(all));
    },
    async rename(id, name) {
      const all = JSON.parse(localStorage.getItem("oe.projects") || "{}");
      if (all[id]) all[id].name = name;
      localStorage.setItem("oe.projects", JSON.stringify(all));
    },
  },
  export: {
    async start() { throw new Error("Export needs the desktop app."); },
    onProgress() { return () => {}; },
  },
  ai: null,
  on() { return () => {}; },
};

export const bridge = native ? { isNative: true, ...native } : web;

export function mediaUrl(material) {
  if (!material) return "";
  if (material.url) return material.url;
  const path = material.proxyPath || material.path;
  return bridge.media.fileUrl ? bridge.media.fileUrl(path) : path;
}

// Disk paths of files dropped from Finder (blob files in a plain browser have none).
export function pathsOf(files) {
  return [...files].map((file) => bridge.media.pathOf?.(file)).filter(Boolean);
}
