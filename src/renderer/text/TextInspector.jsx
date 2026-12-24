// Right panel for a text or caption clip.

import { useEditor } from "../store.js";
import { TextTab } from "./TextTab.jsx";
import { AnimationTab } from "./AnimationTab.jsx";
import { TtsTab } from "./TtsTab.jsx";
import { CaptionList } from "./CaptionList.jsx";
import "./text.css";

// `extraTabs` ([{ id, label, render({ segment, material, track, project }) }])
// are placed after Animation (where "Tracking" goes).
export function TextInspector({ segment, material, track, project, extraTabs = [] }) {
  const tab = useEditor((s) => s.inspectorTab);
  const tabs = [
    ...(material.caption ? [{ id: "captions", label: material.lyric ? "Lyrics" : "Captions" }] : []),
    { id: "text", label: "Text" },
    { id: "animation", label: "Animation" },
    ...extraTabs,
    { id: "tts", label: "Text-to-speech" },
  ];
  const active = tabs.find((t) => t.id === tab) || tabs[0];
  // Clip tabs restart their local choices when the selection changes; the
  // caption list keeps its view while you move through captions.
  const props = { segment, material, track, project };
  return (
    <div className="txt-root">
      <div className="txt-tabs">
        {tabs.map((t) => (
          <button key={t.id} type="button" className={active.id === t.id ? "on" : ""} onClick={() => useEditor.setState({ inspectorTab: t.id })}>{t.label}</button>
        ))}
      </div>
      {active.id === "captions" && <CaptionList />}
      {active.id === "text" && <TextTab key={segment.id} {...props} />}
      {active.id === "animation" && <AnimationTab key={segment.id} {...props} />}
      {active.id === "tts" && <TtsTab key={segment.id} {...props} />}
      {active.render?.(props)}
    </div>
  );
}
