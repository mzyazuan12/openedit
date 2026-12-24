// Panels for effect, filter and transition clips, and the filter group of a
// video clip.

import { useEditor } from "../store.js";
import { US } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { listEffects } from "../registry.js";
import { ColorInput } from "../components/Controls.jsx";
import { Checkbox, Combo, Group, IconButton, Row, Slider } from "../color/ui.jsx";
import { useValue, write, reset } from "../color/edit.js";

export function FilterGroup({ segment }) {
  const amount = useValue(segment, "filter.intensity", 100);
  const effect = listEffects("filter").find((f) => f.id === segment.filter?.id);
  if (!segment.filter) return null;
  const keys = { segment, paths: ["filter.intensity"], defaults: { "filter.intensity": 100 } };
  return (
    <Group title="Filters" onReset={() => reset(segment.id, { "filter.intensity": 100 })}>
      <Row label="Name">
        <span className="clr-grow">{effect?.name || "Filter"}</span>
        <IconButton icon="trash" title="Delete" onClick={() => useEditor.getState().update(segment.id, { filter: null })} />
      </Row>
      <Slider label="Intensity" def={100} value={Math.round(amount)} onChange={(v) => write(segment.id, { "filter.intensity": v })} keyframes={keys} />
    </Group>
  );
}

export function EffectPanel({ segment, material }) {
  const update = useEditor((s) => s.update);
  const effect = listEffects("video").find((e) => e.id === material.effectId);
  if (!effect) return <div className="empty">This effect is not in the library.</div>;
  const params = segment.params || {};
  const set = (key, value) => update(segment.id, { params: { ...params, [key]: value } }, `fx-${key}`);
  return (
    <Group title="Details" onReset={() => update(segment.id, { params: Object.fromEntries((effect.params || []).map((p) => [p.key, p.default])) })}>
      <Row label="Name">{effect.name}</Row>
      <div className="clr-stack">
        {(effect.params || []).map((p) => {
          const value = params[p.key] ?? p.default;
          if (p.type === "range" || p.type === "float") return <Slider key={p.key} label={p.label} min={p.min} max={p.max} step={p.step || 1} def={p.default} value={value} onChange={(v) => set(p.key, v)} />;
          if (p.type === "color") return <Row key={p.key} label={p.label}><ColorInput value={value} onChange={(v) => set(p.key, v)} /></Row>;
          if (p.type === "bool" || p.type === "toggle") return <Row key={p.key} label={p.label}><Checkbox title={p.label} on={Boolean(value)} onChange={(v) => set(p.key, v)} /></Row>;
          if (p.options) return <Row key={p.key} label={p.label}><Combo label={p.label} value={value} options={p.options} onChange={(v) => set(p.key, typeof p.default === "number" ? Number(v) : v)} /></Row>;
          return null;
        })}
      </div>
    </Group>
  );
}

export function FilterPanel({ segment, material }) {
  const update = useEditor((s) => s.update);
  const filters = listEffects("filter").filter((f) => f.id !== "lut");
  const lut = material.filterId === "lut";
  return (
    <Group title="Filter parameters" onReset={() => update(segment.id, { intensity: 100 })}>
      <Row label="Name">
        {lut ? material.name : <Combo label="Filter" value={material.filterId} options={filters.map((f) => ({ value: f.id, label: f.name }))}
          onChange={(id) => useEditor.getState().updateMaterial(material.id, { filterId: id, name: filters.find((f) => f.id === id).name })} />}
      </Row>
      <Slider label="Intensity" def={100} value={segment.intensity ?? 100} onChange={(v) => update(segment.id, { intensity: v }, "filter-i")} />
    </Group>
  );
}

export function TransitionPanel({ segment }) {
  const update = useEditor((s) => s.update);
  const list = listEffects("transition");
  const current = segment.transition;
  const applyAll = () => {
    const s = useEditor.getState();
    let project = s.project;
    for (const seg of project.tracks.find((t) => t.main).segments.slice(0, -1)) project = ops.updateSegment(project, seg.id, { transition: { ...current } });
    s.commit(project, { label: "Apply transition to all" });
    s.showToast("Applied to every cut on the main track.");
  };
  return (
    <>
      <div className="ibody">
        <Group title="Transition parameters" onReset={() => update(segment.id, { transition: { ...current, duration: 500_000 } })}>
          <Row label="Name">
            <Combo label="Transition" value={current.id} options={list.map((t) => ({ value: t.id, label: t.name }))} onChange={(id) => update(segment.id, { transition: { ...current, id } })} />
            <IconButton icon="trash" title="Remove transition" onClick={() => { update(segment.id, { transition: null }); useEditor.setState({ inspectorTab: null }); }} />
          </Row>
          <Slider label="Duration" min={0.1} max={Math.max(0.2, Math.round((segment.duration / US / 2) * 10) / 10)} step={0.1} def={0.5} value={current.duration / US} onChange={(v) => update(segment.id, { transition: { ...current, duration: Math.round(v * US) } }, "tr-d")} />
        </Group>
      </div>
      <div className="ins-foot"><button type="button" className="clr-btn" onClick={applyAll}>Apply to all</button></div>
    </>
  );
}
