// Timeline toolbar buttons for a selected audio clip: add a beat by hand,
// auto beat (two densities), clear, and cut the main track on the beats.

import { useEditor } from "../store.js";
import { addBeat, removeBeatNear, cutOnBeats } from "../../engine/audio/beats.js";
import { Combo } from "./controls.jsx";
import { useJobs, jobSummary } from "./jobs.js";
import { autoBeats } from "./actions.js";
import "./audio.css";

export function BeatsTools({ segment }) {
  const time = useEditor((s) => s.time);
  const update = useEditor((s) => s.update);
  const job = useJobs((s) => s.jobs[`${segment.id}:beats`]);
  const local = time - segment.start;
  const inside = local >= 0 && local <= segment.duration;
  const beats = segment.beats || [];
  const near = beats.some((b) => Math.abs(b - local) <= 100_000);

  const cut = () => {
    const s = useEditor.getState();
    const { project, cuts } = cutOnBeats(s.project, segment.id);
    if (cuts) s.commit(project, { label: "Cut on beats" });
    s.showToast(cuts ? `Cut the main track at ${cuts} beats.` : "No main-track clip lies across these beats.");
  };

  return (
    <span className="au-beats">
      <button type="button" className="au-toolbtn" disabled={!inside} title={near ? "Remove beat" : "Add beat"}
        onClick={() => update(segment.id, { beats: near ? removeBeatNear(segment, local) : addBeat(segment, local) })}>
        {near ? "Remove beat" : "Add beat"}
      </button>
      <Combo className="au-toolbtn" title="Auto beat" value={null} disabled={Boolean(job && !job.error)}
        options={[{ value: 1, label: "Beat 1" }, { value: 2, label: "Beat 2" }]} onChange={(level) => autoBeats(segment.id, level)}>
        {job && !job.error ? jobSummary(job) : "Auto beat"}
      </Combo>
      <button type="button" className="au-toolbtn" disabled={!beats.length} onClick={() => update(segment.id, { beats: [] })}>Clear beats</button>
      <button type="button" className="au-toolbtn" disabled={!beats.length} onClick={cut}>Cut on beats</button>
    </span>
  );
}
