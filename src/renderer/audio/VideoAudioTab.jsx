// The Audio tab of a video clip: "Basic" | "Voice changer", or the
// "Audio is separated" state once the sound was extracted.

import { useState } from "react";
import { AudioBasicPanel } from "./AudioBasicPanel.jsx";
import { VoiceChangerPanel } from "./VoiceChangerPanel.jsx";
import { Segmented } from "./controls.jsx";
import { recoverAudio, extractAudio } from "./actions.js";
import "./audio.css";

export function VideoAudioTab({ segment, material, track, project }) {
  const [sub, setSub] = useState("basic");
  if (material?.hasAudio === false) return <div className="au-panel au-hint">This clip has no sound.</div>;
  if (segment.audioDetached) {
    return (
      <div className="au-panel au-detached">
        <svg width="140" height="80" viewBox="0 0 140 80" fill="none" stroke="#636363" strokeWidth="1.5">
          <rect x="12" y="10" width="116" height="26" rx="4" />
          <rect x="12" y="46" width="116" height="26" rx="4" strokeDasharray="4 3" />
          <path d="M24 59h6l4-7 5 14 5-11 4 8 4-4h8" stroke="var(--accent)" />
        </svg>
        <strong>Audio is separated</strong>
        <span className="au-hint">Only the audio of current clip is restored.<br />Audio which was separated won't be affected.</span>
        <button type="button" className="au-btn primary" style={{ width: 120, height: 26 }} onClick={() => recoverAudio(segment.id)}>Recover audio</button>
      </div>
    );
  }
  const props = { segment, material, track, project };
  return (
    <div className="au-panel" style={{ gap: 12 }}>
      <Segmented value={sub} options={[["basic", "Basic"], ["voice", "Voice changer"]]} onChange={setSub} />
      {sub === "basic" ? (
        <>
          <AudioBasicPanel {...props} />
          <button type="button" className="au-btn" style={{ height: 22, alignSelf: "flex-start" }} onClick={() => extractAudio(segment.id)}>Extract audio</button>
        </>
      ) : <VoiceChangerPanel {...props} />}
    </div>
  );
}
