// Adjust > Basic: Auto adjust, Color match, Color correction, LUT, Adjust.

import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { createMaterial } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { parseLut } from "../../engine/effects/filter/lut.js";
import { autoLevels, autoCorrection, labStats } from "../../engine/effects/color/_analysis.js";
import { Group, Slider, Row, Combo, Switch } from "./ui.jsx";
import { ADJUST_BLOCKS, ADJUST_DEFAULTS, isVisualSegment } from "./model.js";
import { write, reset, editSegment, useValue, segmentNow } from "./edit.js";
import { grabFrame, mediaSegmentFor } from "./frames.js";

const toast = (message) => useEditor.getState().showToast(message);

// Measures the clip under the playhead and hands the pixels to `use`.
async function measure(segmentId, use) {
  const now = segmentNow(segmentId);
  if (!now) return;
  try {
    const source = mediaSegmentFor(now.state.project, now.segment, now.state.time);
    const frame = await grabFrame(now.state.project, source, now.state.time);
    write(segmentId, use(frame), "measure");
  } catch (error) {
    toast(error.message);
  }
}

export function AdjustBasic({ segment }) {
  return (
    <div className="clr-content">
      <AutoAdjust segment={segment} />
      <ColorMatch segment={segment} />
      <ColorCorrection segment={segment} />
      <Lut segment={segment} />
      <Sliders segment={segment} />
    </div>
  );
}

function AutoAdjust({ segment }) {
  const on = Boolean(segment.adjust?.auto?.on);
  const intensity = useValue(segment, "adjust.auto.intensity", 100);
  const enable = (value) => {
    if (!value) return write(segment.id, { "adjust.auto.on": false });
    return measure(segment.id, (frame) => ({ "adjust.auto.on": true, "adjust.auto.intensity": intensity, ...Object.fromEntries(Object.entries(autoLevels(frame.data)).map(([k, v]) => [`adjust.auto.${k}`, v])) }));
  };
  const keys = { segment, paths: ["adjust.auto.intensity"], defaults: { "adjust.auto.intensity": 100 } };
  return (
    <Group key={on ? "on" : "off"} title="Auto adjust" checked={on} onCheck={enable} defaultOpen={on} keyframes={keys} onReset={() => reset(segment.id, { "adjust.auto.on": false, "adjust.auto.intensity": 100 })}>
      <Slider label="Intensity" def={100} value={intensity} onChange={(v) => (on ? write(segment.id, { "adjust.auto.intensity": v }) : enable(true))} keyframes={keys} />
    </Group>
  );
}

function ColorMatch({ segment }) {
  const project = useEditor((s) => s.project);
  const match = segment.adjust?.match;
  const on = Boolean(match?.on);
  const intensity = useValue(segment, "adjust.match.intensity", 85);
  const [ref, setRef] = useState(match?.refSegmentId || "");
  const sources = project.tracks.flatMap((track) => track.segments.filter((s) => s.id !== segment.id && isVisualSegment(project, track, s)));

  const apply = async (referenceId) => {
    setRef(referenceId);
    const now = segmentNow(segment.id);
    const reference = now && now.state.project.tracks.flatMap((t) => t.segments).find((s) => s.id === referenceId);
    if (!reference) return;
    try {
      const source = mediaSegmentFor(now.state.project, now.segment, now.state.time);
      const mine = await grabFrame(now.state.project, source, now.state.time);
      // The reference is read at the playhead when it covers it, else at its middle.
      const inside = now.state.time >= reference.start && now.state.time < reference.start + reference.duration;
      const theirs = await grabFrame(now.state.project, reference, inside ? now.state.time : reference.start + reference.duration / 2);
      write(segment.id, {
        "adjust.match.on": true,
        "adjust.match.intensity": intensity,
        "adjust.match.refSegmentId": referenceId,
        "adjust.match.source": labStats(mine.data),
        "adjust.match.target": labStats(theirs.data),
        "adjust.match.thumb": theirs.url,
      }, "match");
    } catch (error) {
      toast(error.message);
    }
  };
  const label = (s) => `${project.materials[s.materialId]?.name || "Clip"} (${(s.start / 1e6).toFixed(1)}s)`;
  return (
    <Group key={on ? "on" : "off"} title="Color match" checked={on} defaultOpen={on}
      onCheck={(value) => (value ? (ref || sources[0] ? apply(ref || sources[0].id) : toast("Add a second clip to match colours with.")) : write(segment.id, { "adjust.match.on": false }))}>
      <span className="clr-note">Select a frame or import an image.</span>
      <Row label="Source">
        {match?.thumb ? <img className="clr-thumb" alt="" src={match.thumb} /> : <span className="clr-thumb" />}
        <Combo label="Source" value={ref} onChange={apply} options={[{ value: "", label: sources.length ? "Choose a clip" : "No other clips" }, ...sources.map((s) => ({ value: s.id, label: label(s) }))]} />
      </Row>
      <Slider label="Intensity" def={85} value={intensity} onChange={(v) => write(segment.id, { "adjust.match.intensity": v })} />
    </Group>
  );
}

function ColorCorrection({ segment }) {
  const on = Boolean(segment.adjust?.correct?.on);
  const intensity = useValue(segment, "adjust.correct.intensity", 80);
  const enable = (value) => {
    if (!value) return write(segment.id, { "adjust.correct.on": false });
    return measure(segment.id, (frame) => ({ "adjust.correct.on": true, "adjust.correct.intensity": intensity, "adjust.correct.values": autoCorrection(frame.data) }));
  };
  return (
    <Group key={on ? "on" : "off"} title="Color correction" checked={on} onCheck={enable} defaultOpen={on} onReset={() => reset(segment.id, { "adjust.correct.on": false, "adjust.correct.intensity": 80 })}>
      <Slider label="Intensity" def={80} value={intensity} onChange={(v) => (on ? write(segment.id, { "adjust.correct.intensity": v }) : enable(true))} />
    </Group>
  );
}

// LUTs already in the project.
export const projectLuts = (project) => Object.values(project.materials).filter((m) => (m.kind === "lut" || m.kind === "filter") && m.lut);

export function importLutInto(segmentId, file) {
  return file.text().then((text) => {
    try {
      parseLut(text);
    } catch (error) {
      toast(`Couldn't read ${file.name}: ${error.message}`);
      return null;
    }
    const state = useEditor.getState();
    const material = createMaterial("lut", { name: file.name.replace(/\.(cube|3dl)$/i, ""), lut: text, imported: false });
    state.commit(ops.addMaterial(state.project, material), { label: "Import LUT" });
    write(segmentId, { "adjust.lut.materialId": material.id, "adjust.lut.intensity": 100, "adjust.off.lut": false }, "lut");
    return material.id;
  });
}

function Lut({ segment }) {
  const project = useEditor((s) => s.project);
  const lut = segment.adjust?.lut;
  const on = Boolean(lut?.materialId) && !segment.adjust?.off?.lut;
  const intensity = useValue(segment, "adjust.lut.intensity", 100);
  const file = useRef(null);
  const luts = projectLuts(project);
  const keys = { segment, paths: ["adjust.lut.intensity"], defaults: { "adjust.lut.intensity": 100 } };
  const choose = (id) => {
    if (id === "import") return file.current.click();
    return write(segment.id, { "adjust.lut.materialId": id || null, "adjust.lut.intensity": intensity, "adjust.off.lut": false }, "lut");
  };
  return (
    <>
    <input ref={file} type="file" accept=".cube,.3dl" hidden onChange={(e) => { const [f] = e.target.files; if (f) importLutInto(segment.id, f); e.target.value = ""; }} />
    <Group key={on ? "on" : "off"} title="LUT" checked={on} defaultOpen={on} keyframes={keys}
      onCheck={(value) => (value ? (lut?.materialId ? write(segment.id, { "adjust.off.lut": false }) : luts[0] ? choose(luts[0].id) : file.current.click()) : write(segment.id, { "adjust.off.lut": true }))}
      onReset={() => reset(segment.id, { "adjust.lut.materialId": null, "adjust.lut.intensity": 100, "adjust.lut.protectSkin": false, "adjust.off.lut": false })}>
      <Row label="Name">
        <Combo label="Name" value={lut?.materialId || ""} onChange={choose} options={[{ value: "", label: "None" }, ...luts.map((m) => ({ value: m.id, label: m.name })), { value: "import", label: "Import LUT (.cube, .3dl)..." }]} />
      </Row>
      <Slider label="Intensity" def={100} value={intensity} onChange={(v) => write(segment.id, { "adjust.lut.intensity": v })} keyframes={keys} />
      <Row label="Protect skin tone">
        <span className="clr-grow" />
        <Switch label="Protect skin tone" on={Boolean(lut?.protectSkin)} onChange={(v) => write(segment.id, { "adjust.lut.protectSkin": v })} />
      </Row>
      <span className="clr-note">Turn it on to make skin tones more natural.</span>
    </Group>
    </>
  );
}

function Sliders({ segment }) {
  const paths = ADJUST_BLOCKS.flatMap(([, rows]) => rows).map(([key]) => `adjust.${key}`);
  const on = !segment.adjust?.off?.basic;
  return (
    <Group title="Adjust" checked={on} onCheck={(v) => write(segment.id, { "adjust.off.basic": !v })} keyframes={{ segment, paths, defaults: ADJUST_DEFAULTS }} onReset={() => reset(segment.id, ADJUST_DEFAULTS)}>
      {ADJUST_BLOCKS.map(([title, rows]) => (
        <div className="clr-block" key={title}>
          <div className="clr-sub">{title}</div>
          {rows.map(([key, label, min, gradient]) => <AdjustSlider key={key} segment={segment} path={`adjust.${key}`} label={label} min={min} gradient={gradient} />)}
        </div>
      ))}
    </Group>
  );
}

function AdjustSlider({ segment, path, label, min, gradient }) {
  const value = useValue(segment, path);
  return <Slider label={label} min={min} value={value} gradient={gradient} onChange={(v) => write(segment.id, { [path]: v })} keyframes={{ segment, paths: [path] }} />;
}
