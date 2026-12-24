// Progress of long audio and video jobs, per clip, for the group headers.

import { create } from "zustand";

export const useJobs = create((set, get) => ({
  jobs: {}, // key → { label, progress, error, jobId }
  start(key, label, extra = {}) {
    set({ jobs: { ...get().jobs, [key]: { label, progress: null, error: null, ...extra } } });
  },
  update(key, patch) {
    if (get().jobs[key]) set({ jobs: { ...get().jobs, [key]: { ...get().jobs[key], ...patch } } });
  },
  fail(key, message) {
    set({ jobs: { ...get().jobs, [key]: { label: "", progress: null, error: message } } });
  },
  done(key) {
    const jobs = { ...get().jobs };
    delete jobs[key];
    set({ jobs });
  },
}));

export function jobSummary(job) {
  if (!job || job.error) return "";
  return job.progress == null ? "Processing..." : `Processing ${Math.round(job.progress * 100)}%`;
}
