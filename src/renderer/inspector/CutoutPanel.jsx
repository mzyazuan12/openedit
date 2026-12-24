// Video > Remove BG: automatic removal, chroma key and brushing by hand.

import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { createMaterial, findSegment } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { useJobs } from "../audio/jobs.js";
import { ChromaSection } from "../color/index.js";
import { makeMask } from "../color/model.js";
import { Group } from "../color/ui.jsx";
import { JobProgress, originalOf } from "../videotools/index.js";

const keyOf = (id) => `${id}:cutout`;

// Swaps the clip for a copy without its background; `cutout` remembers the
// file it came from so the group's checkbox can bring it back.
async function removeBackground(segmentId) {
  const jobs = useJobs.getState();
  const key = keyOf(segmentId);
  const { project } = useEditor.getState();
  const { segment } = findSegment(project, segmentId);
  const material = project.materials[segment.materialId];
  jobs.start(key, "Removing background");
  const off = bridge.ai.onProgress?.((p) => p.task === "removebg" && useJobs.getState().update(key, { progress: p.progress }));
  try {
    const result = await bridge.ai.removeBackground({ path: material.path, kind: material.kind, start: segment.sourceStart, duration: Math.round(segment.duration * (segment.speed || 1)) });
    const state = useEditor.getState();
    const now = findSegment(state.project, segmentId)?.segment;
    // The clip may have been deleted or changed while the model was running.
    if (!now || now.materialId !== segment.materialId) return useJobs.getState().done(key);
    const { id: _drop, ...rest } = material;
    const cut = createMaterial(material.kind, { ...rest, name: `${material.name} (cutout)`, path: result.path, proxyPath: null, url: null, alpha: true, imported: false, duration: result.duration ?? material.duration });
    const shift = segment.sourceStart - (result.sourceStart ?? 0);
    let next = ops.addMaterial(state.project, cut);
    next = ops.updateSegment(next, segmentId, { materialId: cut.id, sourceStart: Math.max(0, now.sourceStart - shift), cutout: { materialId: material.id, shift } });
    state.commit(next, { label: "Remove background" });
    useJobs.getState().done(key);
  } catch (error) {
    useJobs.getState().fail(key, error.message);
  } finally {
    off?.();
  }
}

function restoreBackground(segmentId) {
  const state = useEditor.getState();
  const now = findSegment(state.project, segmentId)?.segment;
  if (!now?.cutout) return;
  state.commit(ops.updateSegment(state.project, segmentId, { materialId: now.cutout.materialId, sourceStart: now.sourceStart + now.cutout.shift, cutout: null }), { label: "Restore background" });
}

export function CutoutPanel({ segment, material }) {
  const project = useEditor((s) => s.project);
  const job = useJobs((s) => s.jobs[keyOf(segment.id)]);
  const busy = Boolean(job && !job.error);
  const on = Boolean(segment.cutout) || busy;
  const usable = bridge.ai?.removeBackground && (material.path || originalOf(project, segment).material?.path);
  const toggle = (value) => {
    if (busy) return;
    if (value) removeBackground(segment.id);
    else restoreBackground(segment.id);
  };
  const brush = segment.mask?.id === "brush";
  const byHand = (value) => useEditor.getState().update(segment.id, { mask: value ? makeMask("brush") : null });
  return (
    <div className="ibody">
      <Group title="Auto removal" checked={on} onCheck={toggle}>
        <span className="clr-note">{usable ? "Keeps the person or main subject and removes everything behind it. Runs on this Mac." : "Automatic removal needs a media file and the desktop app."}</span>
        {job && <JobProgress job={job} />}
      </Group>
      <ChromaSection segment={segment} />
      <Group title="Custom removal" checked={brush} onCheck={byHand}>
        <span className="clr-note">Paint over the picture to choose what stays.</span>
        {brush && <button type="button" className="clr-btn" onClick={() => useEditor.setState({ inspectorTab: "video", inspectorSub: "mask" })}>Brush settings</button>}
      </Group>
    </div>
  );
}
