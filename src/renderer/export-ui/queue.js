// Runs the files of one export one after another. It lives outside the dialog,
// so closing the window (or going back to the home page) does not stop it.

import { create } from "zustand";
import { bridge } from "../bridge.js";
import { useEditor } from "../store.js";

const waiting = new Map(); // jobId → resolve
const settled = new Map(); // jobId → final event that arrived early
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  bridge.export.onProgress?.((event) => {
    const state = useExportQueue.getState();
    if (state.jobId === event.jobId) useExportQueue.setState({ progress: event });
    if (!event.done) return;
    const resolve = waiting.get(event.jobId);
    if (resolve) {
      waiting.delete(event.jobId);
      resolve(event);
    } else settled.set(event.jobId, event);
  });
}

const finished = (jobId) =>
  new Promise((resolve) => {
    const early = settled.get(jobId);
    if (early) {
      settled.delete(jobId);
      resolve(early);
    } else waiting.set(jobId, resolve);
  });

// Saves text without the desktop helper: the browser's own download.
export function download(name, blob) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export async function writeTextFile(path, text) {
  if (bridge.xport?.writeText) return bridge.xport.writeText(path, text);
  download(path.split("/").pop(), new Blob([text], { type: "text/plain;charset=utf-8" }));
  return path;
}

export const useExportQueue = create((set, get) => ({
  status: "idle",   // idle | running | done | failed | cancelled
  tasks: [],
  index: 0,
  jobId: null,
  progress: null,   // latest event of the running job
  outputs: [],      // { kind, path }
  error: null,
  info: null,       // what the exporting page shows: { title, duration, size, … }

  async start(tasks, info) {
    if (get().status === "running" || !tasks.length) return;
    listen();
    set({ status: "running", tasks, index: 0, jobId: null, progress: null, outputs: [], error: null, info });
    const outputs = [];
    try {
      for (let i = 0; i < tasks.length; i += 1) {
        if (get().status !== "running") return;
        const task = tasks[i];
        set({ index: i, jobId: null, progress: null });
        if (task.kind === "captions") {
          outputs.push({ kind: task.kind, path: await writeTextFile(task.path, task.text) });
        } else {
          const job = await bridge.export.start(task.options);
          if (get().status !== "running") {
            await bridge.export.cancel(job.jobId);
            return;
          }
          set({ jobId: job.jobId, progress: { jobId: job.jobId, frame: 0, frames: job.frames, done: false } });
          const result = await finished(job.jobId);
          if (result.cancelled) return set({ status: "cancelled", outputs });
          if (result.error) throw new Error(result.error);
          outputs.push({ kind: task.kind, path: result.path || job.path });
        }
        set({ outputs: [...outputs] });
      }
      set({ status: "done", outputs, jobId: null });
      useEditor.getState().showToast?.("Export finished.");
    } catch (error) {
      set({ status: "failed", error: error.message, outputs, jobId: null });
      useEditor.getState().showToast?.(`Couldn't export: ${error.message}`);
    }
  },

  async cancel() {
    const { jobId, status } = get();
    if (status !== "running") return;
    set({ status: "cancelled" });
    if (jobId) await bridge.export.cancel(jobId);
  },

  reset() {
    if (get().status !== "running") set({ status: "idle", tasks: [], outputs: [], error: null, progress: null, info: null });
  },
}));

// 0..1 across all files.
export function overallProgress(state) {
  if (state.status === "done") return 1;
  const total = state.tasks.length || 1;
  const p = state.progress;
  const current = p?.frames ? Math.min(0.99, p.frame / p.frames) : 0;
  return Math.min(1, (state.index + current) / total);
}
