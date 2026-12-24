// Runs one "add to timeline" job at a time, with its progress.

import { useState } from "react";
import { useEditor } from "../store.js";

export function useAdd() {
  const [job, setJob] = useState(null); // { id, progress }
  const run = async (id, fn) => {
    if (job) return;
    setJob({ id, progress: 0 });
    try {
      await fn((progress) => setJob({ id, progress }));
    } catch (error) {
      console.error(error);
      useEditor.getState().showToast(error.message);
    }
    setJob(null);
  };
  return { run, progressOf: (id) => (job?.id === id && job.progress > 0 ? job.progress : null), busy: Boolean(job) };
}
