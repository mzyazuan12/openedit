// The right panel. It picks the tabs for whatever is selected; the panels
// themselves live in ../inspector, ../color, ../audio, ../text, ../videotools
// and ../timeline.

import { TabStrip } from "../components/TabStrip.jsx";
import { useState } from "react";
import { useEditor } from "../store.js";
import { findSegment } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { AdjustPanel, BlendGroup, CanvasGroup, MaskTab, MotionBlurGroup, RetouchPanel } from "../color/index.js";
import { Segmented } from "../color/ui.jsx";
import { AudioBasicPanel, VideoAudioTab, VoiceChangerPanel } from "../audio/index.js";
import { CameraTrackingGroup, SpeedStandardPanel, TrackingPanel, TrackMaskGroup, VideoProcessingGroups } from "../videotools/index.js";
import { SpeedCurvePanel } from "../timeline/SpeedCurve.jsx";
import { TextInspector } from "../text/TextInspector.jsx";
import { TransformGroup } from "../inspector/TransformGroup.jsx";
import { AnimationPanel } from "../inspector/AnimationPanel.jsx";
import { CutoutPanel } from "../inspector/CutoutPanel.jsx";
import { EffectPanel, FilterGroup, FilterPanel, TransitionPanel } from "../inspector/ClipPanels.jsx";
import { MultiSelection, Notice } from "../inspector/MultiSelection.jsx";
import { ProjectDetails } from "../inspector/ProjectDetails.jsx";
import * as timeline from "../timeline/actions.js";
import "../inspector/inspector.css";

const body = (Panel) => (props) => <div className="ibody"><Panel {...props} /></div>;
const Tracking = body(TrackingPanel);

const TABS = {
  video: [["video", "Video", VideoTab], ["audio", "Audio", body(VideoAudioTab)], ["speed", "Speed", SpeedTab], ["animation", "Animation", AnimationPanel], ["tracking", "Tracking", Tracking], ["adjust", "Adjustment", AdjustPanel]],
  image: [["video", "Video", VideoTab], ["animation", "Animation", AnimationPanel], ["tracking", "Tracking", Tracking], ["adjust", "Adjustment", AdjustPanel]],
  compound: [["video", "Video", VideoTab], ["audio", "Audio", body(AudioBasicPanel)], ["animation", "Animation", AnimationPanel], ["adjust", "Adjustment", AdjustPanel]],
  audio: [["audio", "Basic", body(AudioBasicPanel)], ["voice", "Voice changer", body(VoiceChangerPanel)], ["speed", "Speed", SpeedTab]],
  sticker: [["sticker", "Basic", StickerTab], ["animation", "Animation", (props) => <AnimationPanel {...props} loop />], ["tracking", "Tracking", Tracking]],
  effect: [["effect", "Basic", body(EffectPanel)], ["mask", "Mask", MaskTab]],
  filter: [["filter", "Basic", body(FilterPanel)]],
  adjust: [["adjust", "Adjustment", AdjustPanel]],
};

export function Inspector() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const tab = useEditor((s) => s.inspectorTab);
  if (selection.length > 1) return <MultiSelection />;
  const found = selection.length === 1 ? findSegment(project, selection[0]) : null;
  if (!found) return <ProjectDetails />;

  const { segment, track } = found;
  const material = project.materials[segment.materialId] || { kind: track.kind };
  const props = { segment, material, track, project };

  if (tab === "transition" && segment.transition && track.main) {
    return <Frame tabs={[["transition", "Transition"]]} active="transition"><TransitionPanel segment={segment} /></Frame>;
  }
  if (material.kind === "text") {
    return <div className="pane inspector"><TextInspector {...props} extraTabs={[{ id: "tracking", label: "Tracking", render: (p) => <Tracking key={p.segment.id} {...p} /> }]} /></div>;
  }
  const tabs = (TABS[material.kind] || TABS[track.kind] || TABS.video).filter(([id]) => id !== "audio" || material.kind !== "video" || material.hasAudio !== false);
  const [active, , Panel] = tabs.find(([id]) => id === tab) || tabs[0];
  return (
    <Frame tabs={tabs} active={active}>
      <Panel key={`${segment.id}:${active}`} {...props} />
    </Frame>
  );
}

function Frame({ tabs, active, children }) {
  return (
    <div className="pane inspector">
      <TabStrip className="itabs" active={active}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={active === id} className={`itab ${active === id ? "on" : ""}`} onClick={() => useEditor.setState({ inspectorTab: id })}>{label}</button>
        ))}
      </TabStrip>
      {children}
    </div>
  );
}

const VIDEO_SUBS = [["basic", "Basic"], ["cutout", "Remove BG"], ["mask", "Mask"], ["retouch", "Retouch"]];

function VideoTab(props) {
  const { segment, material, track } = props;
  const sub = useEditor((s) => s.inspectorSub) || "basic";
  const subs = material.kind === "compound" ? VIDEO_SUBS.filter(([id]) => id !== "cutout" && id !== "retouch") : VIDEO_SUBS;
  const active = subs.some(([id]) => id === sub) ? sub : "basic";
  return (
    <>
      <Segmented tabs={subs} value={active} onChange={(id) => useEditor.setState({ inspectorSub: id })} />
      {active === "basic" && (
        <div className="ibody">
          <FilterGroup segment={segment} />
          <TransformGroup segment={segment} />
          <BlendGroup segment={segment} />
          <VideoProcessingGroups segment={segment} material={material} />
          {material.kind === "video" && <CameraTrackingGroup segment={segment} material={material} />}
          <MotionBlurGroup segment={segment} />
          {track.main && <CanvasGroup segment={segment} />}
          {material.kind === "compound" && <Notice title="Multiple clips included in the group" text="Double-click the group to make adjustments"><button type="button" className="clr-btn" onClick={() => timeline.openCompound(segment.id)}>Open</button></Notice>}
        </div>
      )}
      {active === "cutout" && <CutoutPanel segment={segment} material={material} />}
      {active === "mask" && <><MaskTab segment={segment} material={material} />{segment.mask && <div className="ins-under"><TrackMaskGroup segment={segment} /></div>}</>}
      {active === "retouch" && <RetouchPanel segment={segment} />}
    </>
  );
}

function SpeedTab(props) {
  const { segment, material } = props;
  const [mode, setMode] = useState(segment.speedCurve ? "curve" : "standard");
  if (material.kind === "audio") return <div className="ibody"><SpeedStandardPanel {...props} /></div>;
  const choose = (id) => {
    setMode(id);
    // A clip has one kind of speed at a time.
    const state = useEditor.getState();
    if (id === "standard" && segment.speedCurve) state.commit(ops.setSpeedCurve(state.project, segment.id, null), { label: "Standard speed" });
  };
  return (
    <>
      <Segmented tabs={[["standard", "Standard"], ["curve", "Curve"]]} value={mode} onChange={choose} />
      <div className="ibody">{mode === "curve" ? <SpeedCurvePanel segment={segment} /> : <SpeedStandardPanel {...props} />}</div>
    </>
  );
}

function StickerTab({ segment }) {
  return <div className="ibody"><TransformGroup segment={segment} /><BlendGroup segment={segment} /></div>;
}
